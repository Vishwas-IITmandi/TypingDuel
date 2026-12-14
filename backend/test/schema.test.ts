import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../src/db.js";
import { metrics, players, settings } from "./fixtures.js";

test("PostgreSQL enforces canonical identities, pair order and request ownership", async t => {
  const { users } = await players(t);
  const [a, b, c] = users.sort();
  for (const tag of ["", "@tag", "UPPER", "two words"]) {
    await assert.rejects(prisma.user.update({ where: { id: a }, data: { tag } }), /canonical_tag/);
  }
  const pair = { lowUserId: a, highUserId: b, requestedById: a };
  await assert.rejects(prisma.friendship.create({ data: { ...pair, highUserId: a } }), /ordered_pair/);
  await assert.rejects(prisma.friendship.create({ data: { ...pair, highUserId: a, lowUserId: b } }), /ordered_pair/);
  await assert.rejects(prisma.friendship.create({ data: { ...pair, requestedById: c } }), /pair_requester/);
  await assert.rejects(prisma.friendship.create({ data: { ...pair, status: "ACCEPTED" } }), /friendship_acceptance/);
  await assert.rejects(prisma.userBlock.create({ data: { blockerId: a, blockedId: a } }), /no_self_block/);
  const invite = { senderId: a, recipientId: b, expiresAt: new Date(Date.now() + 60000) };
  await assert.rejects(prisma.gameInvite.create({ data: { ...invite, kind: "DUEL" } }), /invite_target/);
  await assert.rejects(prisma.gameInvite.create({ data: { ...invite, kind: "ROOM", target: 15 } }), /invite_target/);
  await assert.rejects(prisma.gameInvite.create({ data: {
    ...invite, kind: "DUEL", recipientId: a, mode: "TIME", target: 30,
  } }), /no_self_invite/);
});

test("PostgreSQL rejects invalid games, missing metrics, duplicates and history deletion", async t => {
  const { users: [userId], games } = await players(t);
  const now = new Date();
  const solo = { ...settings, category: "SOLO", phase: "FINISHED", startedAt: now, finishedAt: now } as const;
  const { id: gameId } = await prisma.game.create({ data: solo });
  games.push(gameId);
  for (const change of [{ seed: -1n }, { seed: 4294967296n }, { target: 10 },
    { mode: "WORDS" as const }, { roundNumber: 1 }, { category: "ROOM" as const, deadlineAt: new Date(+now + 1) },
    { category: "DUEL" as const, isRetry: true, deadlineAt: new Date(+now + 1) }]) {
    await assert.rejects(prisma.game.create({ data: { ...solo, ...change } }), /game_seed|game_preset|game_round|solo_retry/);
  }
  const result = { ...metrics, gameId, userId, completion: "COMPLETED", verification: "LOCAL" } as const;
  for (const change of [{ elapsedMs: 0 }, { correct: null }, { mistakes: 101 }, { accuracy: 101 },
    { extra: -1 }, { consistency: -1 }, { rawWpm: -1 }, { completion: "DNF" as const, placement: 1 }]) {
    await assert.rejects(prisma.gameResult.create({ data: { ...result, ...change } }), /result_|completed_metrics/);
  }
  await prisma.gameResult.create({ data: result });
  await assert.rejects(prisma.gameResult.create({ data: result }), { code: "P2002" });
  await assert.rejects(prisma.game.delete({ where: { id: gameId } }), { code: "P2003" });
  await assert.rejects(prisma.user.delete({ where: { id: userId } }), { code: "P2003" });
});
