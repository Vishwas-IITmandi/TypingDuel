import { prisma } from "./db.js";
import type { GameMode, Prisma } from "./generated/prisma/client.js";
import { lockPair, requireUnblocked } from "./social.js";
import { joinLockedRoom, lockRoom } from "./rooms.js";
import { passage, type Versions } from "./games.js";

type InviteTarget = { kind: "DUEL"; mode: GameMode; target: number } | { kind: "ROOM"; roomId: string };

async function lockFriends(tx: Prisma.TransactionClient, sender: string, recipient: string) {
  const where = await lockPair(tx, sender, recipient);
  await requireUnblocked(tx, sender, recipient);
  const relation = await tx.friendship.findUnique({ where });
  if (relation?.status !== "ACCEPTED") throw new Error("Friends only");
}

function involving(ids: string[]) {
  return { OR: [{ senderId: { in: ids } }, { recipientId: { in: ids } }] };
}

// Both endpoints are locked in UUID order before checking either player's availability.
async function requireAvailable(tx: Prisma.TransactionClient, ids: string[]) {
  const busy = await tx.gameInvite.findFirst({ where: {
    ...involving(ids), kind: "DUEL", status: "ACCEPTED", acceptedGame: { phase: { not: "FINISHED" } },
  } });
  if (busy) throw new Error("Invite unavailable: already playing");
}

export function invite(senderId: string, recipientId: string, target: InviteTarget) {
  return prisma.$transaction(async tx => {
    await lockFriends(tx, senderId, recipientId);
    if (target.kind === "ROOM") {
      const room = await lockRoom(tx, target.roomId);
      if (!room.members.some(m => m.userId === senderId)) throw new Error("Sender not seated");
    } else {
      await requireAvailable(tx, [senderId, recipientId]);
      const pending = await tx.gameInvite.findFirst({ where: {
        kind: "DUEL", status: "PENDING", expiresAt: { gt: new Date() },
        OR: [{ senderId }, { senderId: recipientId, recipientId: senderId }],
      } });
      if (pending) throw new Error("Challenge pending");
    }
    const createdAt = new Date();
    const expiresAt = new Date(+createdAt + (target.kind === "ROOM" ? 300000 : 60000));
    const destination = target.kind === "ROOM"
      ? { kind: target.kind, roomId: target.roomId }
      : { kind: target.kind, mode: target.mode, target: target.target };
    return tx.gameInvite.create({ data: { senderId, recipientId, ...destination, createdAt, expiresAt } });
  });
}

export async function acceptInvite(id: string, userId: string, versions: Versions, duelOnly = false) {
  const accepted = await prisma.$transaction(async tx => {
    const invitation = await tx.gameInvite.findUniqueOrThrow({ where: { id } });
    if (invitation.recipientId !== userId) throw new Error("Recipient only");
    if (duelOnly && invitation.kind !== "DUEL") throw new Error("Duel only");
    await lockFriends(tx, invitation.senderId, userId);
    const participants = [invitation.senderId, userId];
    if (invitation.kind === "DUEL") await requireAvailable(tx, participants);
    const room = invitation.roomId ? await lockRoom(tx, invitation.roomId) : null;
    // Read the time after waiting for every lock, including concurrent acceptances.
    await tx.$queryRaw`SELECT id FROM "GameInvite" WHERE id = ${id}::uuid FOR UPDATE`;
    const current = await tx.gameInvite.findUniqueOrThrow({ where: { id } });
    const respondedAt = new Date();
    if (current.status !== "PENDING" || current.expiresAt <= respondedAt) {
      throw new Error("Invite unavailable");
    }
    let acceptedGameId: string | null = null;
    if (room) {
      if (!await joinLockedRoom(tx, room, userId)) return null;
    } else if (current.kind === "DUEL" && current.mode && current.target) {
      const game = await tx.game.create({ data: {
        category: "DUEL", mode: current.mode, target: current.target, ...passage(versions),
      } });
      acceptedGameId = game.id;
      await tx.gameInvite.updateMany({
        where: { ...involving(participants), id: { not: id }, kind: "DUEL", status: "PENDING" },
        data: { status: "CANCELLED", respondedAt },
      });
    } else {
      throw new Error("Invalid invite target");
    }
    return tx.gameInvite.update({
      where: { id }, data: { status: "ACCEPTED", acceptedGameId, respondedAt },
      include: { acceptedGame: true, sender: { select: { tag: true } }, recipient: { select: { tag: true } } },
    });
  });
  if (!accepted) throw new Error("Room closed");
  return accepted;
}

export function closeChallenge(id: string, actor: string, action: "reject" | "cancel") {
  const owner = action === "reject" ? { recipientId: actor } : { senderId: actor };
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "GameInvite" WHERE id = ${id}::uuid FOR UPDATE`;
    const respondedAt = new Date();
    return tx.gameInvite.update({
      where: { id, ...owner, kind: "DUEL", status: "PENDING", expiresAt: { gt: respondedAt } },
      data: { status: action === "reject" ? "DECLINED" : "CANCELLED", respondedAt },
    });
  });
}

export function expireChallenges(now = new Date(), senders?: string[]) {
  return prisma.gameInvite.updateMany({
    where: { kind: "DUEL", status: "PENDING", expiresAt: { lte: now },
      ...(senders && { senderId: { in: senders } }) },
    data: { status: "EXPIRED", respondedAt: now },
  });
}
