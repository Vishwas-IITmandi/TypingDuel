import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../src/db.js";
import type { GameCategory, GameMode, Prisma } from "../src/generated/prisma/client.js";
import { createRoom } from "../src/rooms.js";
import { myHistory, personalBests, summary } from "../src/stats.js";
import { metrics, players, settings } from "./fixtures.js";

test("18 independent records per player, stable ties, mixed verification and nullable history ordering", async t => {
  const { users: [a, b], games, rooms } = await players(t);
  const { id: roomId } = await createRoom(a);
  rooms.push(roomId);
  const runs: Prisma.GameCreateManyInput[] = [];
  const scores: Prisma.GameResultCreateManyInput[] = [];
  const base = Date.now() - 3600000;
  let roundNumber = 0;
  function game(category: GameCategory, mode: GameMode, target: number, time: number, active = false) {
    const id = randomUUID();
    const finishedAt = new Date(base + time);
    games.push(id);
    runs.push({
      ...settings, id, category, mode, target, phase: active ? "ACTIVE" : "FINISHED",
      startedAt: new Date(+finishedAt - 15000), finishedAt: active ? null : finishedAt,
      deadlineAt: category === "SOLO" && mode === "WORDS" ? null : finishedAt,
      ...(category === "ROOM" && { roomId, roundNumber: ++roundNumber }),
    });
    return { gameId: id, recordedAt: finishedAt };
  }
  const categories = ["SOLO", "DUEL", "ROOM"] as const;
  const expected = new Map<string, number>();
  for (const category of categories) {
    for (const mode of ["TIME", "WORDS"] as const) {
      for (const target of mode === "TIME" ? [15, 30, 60] : [10, 25, 50]) {
        const speed = 30 + expected.size;
        expected.set([category, mode, target].join(), speed);
        const shared = game(category, mode, target, speed);
        for (const userId of [a, b]) {
          const run = category === "SOLO" && userId === b ? game(category, mode, target, speed) : shared;
          scores.push({
            ...metrics, ...run, userId, completion: "COMPLETED", netWpm: speed + (userId === b ? 10 : 0),
            verification: category === "SOLO" ? "LOCAL" : "SERVER_VERIFIED",
            placement: category === "ROOM" ? (userId === b ? 1 : 2) : null,
            outcome: category === "DUEL" ? (userId === b ? "WIN" : "LOSS") : null,
          });
        }
      }
    }
  }
  // Adversarial fixtures bypass finalization to exercise defensive query filters.
  const focus = { category: "ROOM", preset: { mode: "TIME", target: 15 } } as const;
  function extra(time: number, change: Partial<Prisma.GameResultCreateManyInput>, active = false) {
    const run = game("ROOM", "TIME", 15, time, active);
    scores.push({
      ...metrics, ...run, userId: a, netWpm: 99, verification: "SERVER_VERIFIED",
      completion: "COMPLETED", placement: 1, ...change,
    });
    return run.gameId;
  }
  extra(1, { verification: "LOCAL", netWpm: 500 });
  extra(2, { netWpm: 400 }, true);
  extra(3, { accuracy: 80 });
  const tied = [extra(4, {}), extra(4, {})].sort();
  extra(5, {});
  const dnf = extra(6, { completion: "DNF", placement: null, netWpm: null, accuracy: null });
  await prisma.game.createMany({ data: runs });
  await prisma.gameResult.createMany({ data: scores });
  for (const userId of [a, b]) {
    const bests = await personalBests(userId);
    assert.equal(bests.length, 18);
    for (const best of bests) {
      const key = [best.category, best.mode, best.target].join();
      if (key === "ROOM,TIME,15" && userId === a) {
        assert.equal(best.gameId, tied[0]);
        assert.equal(+best.recordedAt, base + 4);
      } else {
        assert.equal(best.netWpm.toNumber(), expected.get(key)! + (userId === b ? 10 : 0));
      }
    }
    for (const category of categories) {
      const history = await myHistory(userId, { category });
      assert.equal(history.length, category === "ROOM" && userId === a ? 11 : 6);
      assert.ok(history.every(r => r.game.category === category && r.userId === userId));
    }
  }
  assert.deepEqual((await personalBests(a, focus.category, focus.preset)).map(r => r.gameId), [tied[0]]);
  const stats = await summary(a, focus);
  assert.ok("dnf" in stats);
  assert.equal(stats.plays, 6);
  assert.equal(stats.completed, 5);
  assert.equal(stats.wins, 4);
  assert.equal(stats.dnf, 1);
  assert.equal(stats.averageWpm?.toNumber(), (42 + 99 * 4) / 5);
  for (const sort of ["recordedAt", "netWpm", "accuracy"] as const) {
    for (const direction of ["asc", "desc"] as const) {
      const rows = await myHistory(a, { ...focus, sort, direction });
      assert.equal(rows.length, 6);
      if (sort !== "recordedAt") assert.equal(rows.at(-1)?.gameId, dnf);
      const values = rows.filter(r => r[sort] !== null);
      for (let i = 1; i < values.length; i++) {
        const diff = Number(values[i][sort]) - Number(values[i - 1][sort]);
        if (!diff) assert.ok(values[i - 1].gameId < values[i].gameId);
        else assert.ok(direction === "asc" ? diff > 0 : diff < 0);
      }
    }
  }
});
