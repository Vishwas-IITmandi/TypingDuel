import { prisma } from "./db.js";
import type { Prisma } from "./generated/prisma/client.js";

export function normalizeTag(tag: string) {
  return tag.trim().replace(/^@/, "").toLowerCase();
}

export function findPlayer(tag: string) {
  return prisma.user.findUnique({
    where: { tag: normalizeTag(tag) },
    select: { id: true, tag: true, displayName: true, avatarRef: true },
  });
}

export class RelationshipError extends Error {}

export function pair(a: string, b: string) {
  const [lowUserId, highUserId] = [a.toLowerCase(), b.toLowerCase()].sort();
  if (lowUserId === highUserId) throw new RelationshipError("Cannot target yourself");
  return { lowUserId, highUserId };
}

// Lock both endpoints in UUID order, even when no friendship exists yet.
// All direct invitations take these locks before locking a room.
export async function lockPair(tx: Prisma.TransactionClient, a: string, b: string) {
  const key = pair(a, b);
  // NO KEY UPDATE allows concurrent foreign-key checks during host transfer.
  await tx.$queryRaw`SELECT id FROM "User" WHERE id IN (${a}::uuid, ${b}::uuid) ORDER BY id FOR NO KEY UPDATE`;
  return { lowUserId_highUserId: key };
}

export async function requireUnblocked(tx: Prisma.TransactionClient, a: string, b: string) {
  const block = await tx.userBlock.findFirst({ where: { OR: [
    { blockerId: a, blockedId: b }, { blockerId: b, blockedId: a },
  ] } });
  if (block) throw new RelationshipError("Blocked pair");
}

type Action = "request" | "accept" | "cancel" | "decline" | "unfriend" | "block" | "unblock";

export function changeFriendship(actor: string, other: string, action: Action) {
  return prisma.$transaction(async tx => {
    const where = await lockPair(tx, actor, other);
    const key = where.lowUserId_highUserId;
    const direction = { blockerId: actor, blockedId: other };
    if (action === "unblock") {
      await tx.userBlock.delete({ where: { blockerId_blockedId: direction } });
      return;
    }
    if (action === "block") {
      await tx.userBlock.create({ data: direction });
      await tx.friendship.deleteMany({ where: key });
    } else {
      await requireUnblocked(tx, actor, other);
      if (action === "request") {
        await tx.friendship.create({ data: { ...key, requestedById: actor } });
        return;
      }
      const relation = await tx.friendship.findUniqueOrThrow({ where });
      if (action === "unfriend") {
        if (relation.status !== "ACCEPTED") throw new RelationshipError("Not friends");
      } else {
        const sender = relation.requestedById === actor.toLowerCase();
        if (relation.status !== "PENDING" || sender !== (action === "cancel")) {
          throw new RelationshipError("Invalid request action");
        }
        if (action === "accept") {
          await tx.friendship.update({ where, data: { status: "ACCEPTED", acceptedAt: new Date() } });
          return;
        }
      }
      await tx.friendship.delete({ where });
    }
    await tx.gameInvite.updateMany({
      where: { status: "PENDING", OR: [
        { senderId: actor, recipientId: other }, { senderId: other, recipientId: actor },
      ] },
      data: { status: "CANCELLED", respondedAt: new Date() },
    });
  });
}
