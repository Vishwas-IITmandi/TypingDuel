import { randomBytes } from "node:crypto";
import { prisma } from "./db.js";
import type { Prisma, RoomMember } from "./generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

// Callers lock the joining user (or both invitation endpoints) before the room.
export async function requireAvailable(tx: Tx, ids: string[]) {
  const seated = await tx.roomMember.findFirst({ where: { userId: { in: ids } } });
  if (seated) throw new Error("Already seated");
  const busy = await tx.gameInvite.findFirst({ where: {
    OR: [{ senderId: { in: ids } }, { recipientId: { in: ids } }],
    kind: "DUEL", status: "ACCEPTED", acceptedGame: { phase: { not: "FINISHED" } },
  } });
  if (busy) throw new Error("Invite unavailable: already playing");
}

async function lockPlayer(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
  await requireAvailable(tx, [id]);
}

export function graceDeadline(now: Date, deadline?: Date | null) {
  return new Date(Math.min(+now + 10000, deadline?.getTime() ?? Infinity));
}

export async function lockRoom(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${id}::uuid FOR UPDATE`;
  const room = await tx.room.findUniqueOrThrow({
    where: { id },
    include: {
      members: { orderBy: [{ joinedAt: "asc" }, { seat: "asc" }] },
      games: { where: { phase: { not: "FINISHED" } } },
    },
  });
  if (room.closedAt) throw new Error("Room closed");
  return room;
}

type Roster = Awaited<ReturnType<typeof lockRoom>>;

async function claimSeat(tx: Tx, room: Roster, userId: string) {
  if (room.games.some(g => g.phase !== "WAITING")) throw new Error("Round in progress");
  if (room.members.some(m => m.userId === userId)) throw new Error("Already seated");
  const seat = [1, 2, 3, 4, 5, 6].find(s => !room.members.some(m => m.seat === s));
  if (!seat) throw new Error("Room full");
  const joinedAt = new Date();
  await tx.gameInvite.updateMany({
    where: { senderId: userId, kind: "DUEL", status: "PENDING" },
    data: { status: "CANCELLED", respondedAt: joinedAt },
  });
  return tx.roomMember.create({ data: { roomId: room.id, userId, seat, joinedAt } });
}

export function createRoom(hostId: string) {
  return prisma.$transaction(async tx => {
    await lockPlayer(tx, hostId);
    const room = await tx.room.create({ data: { joinCode: randomBytes(12).toString("base64url") } });
    await claimSeat(tx, { ...room, games: [], members: [] }, hostId);
    return tx.room.update({ where: { id: room.id }, data: { hostId } });
  });
}

// A link resolves to the same join code. Direct invites also use this path after authorization.
export async function joinLockedRoom(tx: Tx, room: Roster, userId: string) {
  // A delayed expiry task must not let a new join revive an empty room,
  // occupy an expired host's role ahead of a member, or lose a free seat.
  const now = new Date();
  if (room.members.some(m => m.reservedUntil && m.reservedUntil <= now)) {
    const current = await reconcile(tx, room, now);
    if (current.closedAt) return null;
    room = { ...room, ...current };
  }
  if (!room.hostId) throw new Error("Waiting for a member to reconnect");
  const others = { in: room.members.map(m => m.userId) };
  if (await tx.userBlock.findFirst({ where: { OR: [
    { blockerId: userId, blockedId: others }, { blockerId: others, blockedId: userId },
  ] } })) throw new Error("Room unavailable");
  return claimSeat(tx, room, userId);
}

export async function joinRoom(joinCode: string, userId: string) {
  const seat = await prisma.$transaction(async tx => {
    await lockPlayer(tx, userId);
    const { id } = await tx.room.findUniqueOrThrow({ where: { joinCode } });
    return joinLockedRoom(tx, await lockRoom(tx, id), userId);
  });
  // Commit any expiry-driven closure before rejecting the join.
  if (!seat) throw new Error("Room closed");
  return seat;
}

async function successor(tx: Tx, host: string | null, connected: RoomMember[]) {
  if (!host || connected.length < 2) return connected[0]?.userId ?? null;
  const friends = await tx.friendship.findMany({
    where: { status: "ACCEPTED", OR: [
      { lowUserId: host, highUserId: { in: connected.map(m => m.userId) } },
      { highUserId: host, lowUserId: { in: connected.map(m => m.userId) } },
    ] },
  });
  return (connected.find(m => friends.some(f =>
    f.lowUserId === m.userId || f.highUserId === m.userId)) ?? connected[0]).userId;
}

type RoomEvent = { type: "leave" | "disconnect" | "reconnect"; userId: string } | { type: "expire" };

// The live server will schedule expiry. A late reconnect also processes elapsed
// deadlines, so it cannot reclaim an expired seat or displace a successor.
export function updateRoster(roomId: string, event: RoomEvent, now = new Date()) {
  return prisma.$transaction(async tx => {
    const room = await lockRoom(tx, roomId);
    const member = event.type === "expire" ? undefined :
      room.members.find(m => m.userId === event.userId);
    if (event.type !== "expire" && !member) throw new Error("Not seated");
    if (member) {
      const where = { roomId_userId: { roomId, userId: member.userId } };
      if (event.type === "leave") {
        await tx.roomMember.delete({ where });
      } else if (event.type === "disconnect" && !member.reservedUntil) {
        const active = room.games.find(g => g.phase === "ACTIVE");
        await tx.roomMember.update({ where, data: { reservedUntil: graceDeadline(now, active?.deadlineAt) } });
      } else if (event.type === "reconnect" && member.reservedUntil && member.reservedUntil > now) {
        await tx.roomMember.update({ where, data: { reservedUntil: null } });
      }
    }
    return reconcile(tx, room, now);
  });
}

async function reconcile(tx: Tx, room: Roster, now: Date) {
  const roomId = room.id;
  await tx.roomMember.deleteMany({ where: { roomId, reservedUntil: { lte: now } } });
  const members = await tx.roomMember.findMany({
    where: { roomId }, orderBy: [{ joinedAt: "asc" }, { seat: "asc" }],
  });
  const hostId = members.some(m => m.userId === room.hostId) ? room.hostId :
    await successor(tx, room.hostId, members.filter(m => !m.reservedUntil));
  const closedAt = members.length ? null : now;
  const departed = room.members.filter(m => !members.some(n => n.userId === m.userId));
  if (closedAt || departed.length) {
    await tx.gameInvite.updateMany({
      where: { roomId, status: "PENDING", ...(!closedAt && { senderId: { in: departed.map(m => m.userId) } }) },
      data: { status: "CANCELLED", respondedAt: now },
    });
  }
  await tx.room.update({ where: { id: roomId }, data: { hostId, closedAt } });
  return { hostId, closedAt, members };
}
