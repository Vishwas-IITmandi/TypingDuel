import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../src/db.js";
import { countdown, finishGame, saveSolo, startGame } from "../src/games.js";
import { acceptInvite, invite } from "../src/invites.js";
import { changeFriendship } from "../src/social.js";
import { headToHead, myHistory, personalBests, profile, sharedResults, summary } from "../src/stats.js";
import { metrics, players, settings } from "./fixtures.js";

test("solo submissions are atomic, local and retry-aware, including corrected mistakes", async t => {
  const { users: [a, b], games } = await players(t);
  const run = { ...settings, id: randomUUID(), isRetry: false };
  games.push(run.id);
  const score = { ...metrics, accuracy: 100, verification: "SERVER_VERIFIED" };
  await saveSolo(a, run, score);
  await assert.rejects(saveSolo(a, run, score), { code: "P2002" });
  const retry = { ...run, id: randomUUID(), isRetry: true };
  games.push(retry.id);
  await saveSolo(a, retry, { ...score, netWpm: 100, mistakes: 0 });
  const [practice, fresh] = await myHistory(a, { category: "SOLO", sort: "netWpm" });
  assert.equal(practice.game.isRetry, true);
  assert.equal(fresh.game.isRetry, false);
  assert.equal(fresh.verification, "LOCAL");
  assert.equal(fresh.accuracy?.toNumber(), 90);
  assert.equal(fresh.incorrect, 0);
  assert.equal((await personalBests(a))[0].gameId, run.id);
  const stats = await summary(a, { category: "SOLO" });
  assert.equal(stats.plays, 2);
  assert.equal(stats.averageWpm?.toNumber(), 86);
  assert.equal(stats.averageAccuracy?.toNumber(), 95);
  assert.deepEqual(await myHistory(b, { category: "SOLO" }), []);
  assert.deepEqual(await personalBests(b), []);
  assert.deepEqual(await sharedResults(b, run.id), []);
});

test("duel rankings, forfeits, deadline DNFs, permissions and head-to-head totals", async t => {
  const { users: [a, b, c] } = await players(t);
  assert.deepEqual(Object.keys(await profile(c, a)).sort(), ["avatarRef", "displayName", "tag"]);
  await changeFriendship(a, b, "request");
  assert.ok(!("bests" in await profile(b, a)));
  await changeFriendship(b, a, "accept");

  async function match(words = false) {
    const invitation = await invite(a, b, words
      ? { kind: "DUEL", mode: "WORDS", target: 10 }
      : { kind: "DUEL", mode: "TIME", target: 15 });
    const accepted = await acceptInvite(invitation.id, b, settings);
    const id = accepted.acceptedGameId!;
    await countdown(id);
    const playing = await startGame(id);
    assert.equal(+playing.game.deadlineAt! - +playing.game.startedAt!, words ? 180000 : 15000);
    return playing;
  }
  const complete = (userId: string, changes = {}) =>
    ({ userId, completion: "COMPLETED" as const, score: { ...metrics, ...changes } });
  const first = await match();
  assert.throws(() => finishGame(first, [complete(a), complete(c)]), /participants/);
  await assert.rejects(finishGame(first, [complete(a), complete(b, { mistakes: 120 })]), /result_/);
  assert.equal((await prisma.game.findUniqueOrThrow({ where: { id: first.game.id } })).phase, "ACTIVE");
  assert.equal(await prisma.gameResult.count({ where: { gameId: first.game.id } }), 0);
  const timed = await finishGame(first, [complete(b, { netWpm: 72.000001, mistakes: 0 }), complete(a, { netWpm: 72.000002 })]);
  assert.equal(timed.results.find(r => r.userId === a)?.outcome, "WIN");
  assert.ok(timed.results.every(r => r.verification === "SERVER_VERIFIED"));
  await assert.rejects(finishGame(first, [complete(a), complete(b)]));
  const words = await finishGame(await match(true), [complete(a), complete(b, { elapsedMs: 14999, netWpm: 60 })]);
  assert.equal(words.results.find(r => r.userId === a)?.outcome, "LOSS");
  for (const wordMode of [false, true]) {
    const byAccuracy = await finishGame(await match(wordMode), [complete(b), complete(a, { mistakes: 9 })]);
    assert.equal(byAccuracy.results.find(r => r.userId === a)?.outcome, "WIN");
  }
  const draw = await finishGame(await match(), [complete(b), complete(a)]);
  assert.ok(draw.results.every(r => r.outcome === "DRAW"));
  await finishGame(await match(), [
    { userId: a, completion: "ENDED_EARLY" }, { userId: b, completion: "FORFEIT" },
  ]);
  await finishGame(await match(true), [{ userId: a, completion: "FORFEIT" }, complete(b)]);
  const dnfs = await finishGame(await match(true), [a, b].map(userId => ({ userId, completion: "DNF" })));
  assert.ok(dnfs.results.every(r => r.outcome === null));
  const stats = await summary(a, { category: "DUEL" });
  assert.equal(stats.plays, 8);
  assert.equal(stats.completed, 5);
  assert.equal(stats.averageAccuracy?.toNumber(), 90.4);
  assert.equal((await summary(b, { category: "DUEL" })).completed, 6);
  assert.deepEqual(await headToHead(a, b), { wins: 4, losses: 2, draws: 1 });
  assert.deepEqual(await headToHead(c, b), { wins: 0, losses: 0, draws: 0 });
  const friend = await profile(b, a);
  assert.ok("bests" in friend && "headToHead" in friend && !("history" in friend));
  assert.deepEqual(friend.headToHead, { wins: 2, losses: 4, draws: 1 });
  assert.ok("bests" in await profile(a, a));
  assert.equal((await sharedResults(a, first.game.id)).length, 2);
  assert.deepEqual(await sharedResults(c, first.game.id), []);
  await changeFriendship(b, a, "block");
  assert.ok(!("bests" in await profile(b, a)));
  assert.equal((await sharedResults(b, first.game.id)).length, 2);
});
