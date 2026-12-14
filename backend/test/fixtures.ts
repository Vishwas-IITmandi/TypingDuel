import { randomUUID } from "node:crypto";
import { after, type TestContext } from "node:test";
import { prisma } from "../src/db.js";

const url = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || process.env.NODE_ENV === "production") {
  throw new Error("Database tests require a local development database");
}
after(() => prisma.$disconnect());

export const settings = {
  mode: "TIME", target: 15, seed: 4294967295n,
  wordListVersion: "fixture", scoringVersion: "fixture",
} as const;

export const metrics = {
  elapsedMs: 15000, netWpm: 72, rawWpm: 80, accuracy: 90, consistency: 85,
  attempts: 100, mistakes: 10, correct: 90, incorrect: 0, extra: 0, missed: 0,
};

export async function players(t: TestContext, count = 3) {
  const data = Array.from({ length: count }, () => ({
    id: randomUUID(), tag: randomUUID(), displayName: "Player",
  }));
  const users = { in: data.map(u => u.id) };
  const games: string[] = [];
  const rooms: string[] = [];
  t.after(async () => {
    // Delete only this test's synthetic graph, including games created by invitations.
    await prisma.$transaction(async tx => {
      const invites = await tx.gameInvite.findMany({ where: { senderId: users } });
      const ids = { in: [...games, ...invites.flatMap(i => i.acceptedGameId ?? [])] };
      await tx.gameInvite.deleteMany({ where: { senderId: users } });
      await tx.gameResult.deleteMany({ where: { userId: users } });
      await tx.game.deleteMany({ where: { OR: [{ id: ids }, { roomId: { in: rooms } }] } });
      await tx.roomMember.deleteMany({ where: { userId: users } });
      await tx.room.deleteMany({ where: { id: { in: rooms } } });
      await tx.userBlock.deleteMany({ where: { blockerId: users } });
      await tx.friendship.deleteMany({ where: { lowUserId: users } });
      await tx.user.deleteMany({ where: { id: users } });
    }, { timeout: 15000 });
  });
  await prisma.user.createMany({ data });
  return { users: users.in, games, rooms };
}
