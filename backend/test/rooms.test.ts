import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../src/db.js";
import { changeFriendship } from "../src/social.js";
import { acceptInvite, invite } from "../src/invites.js";
import { createRoom, graceDeadline, joinRoom, updateRoster } from "../src/rooms.js";
import { countdown, createRound, finishGame, startGame } from "../src/games.js";
import { metrics, players, settings } from "./fixtures.js";
import { summary } from "../src/stats.js";

async function friends(a: string, b: string) {
  await changeFriendship(a, b, "request");
  await changeFriendship(b, a, "accept");
}

test("one last seat across invites, links and codes, with a reserved seat counted", async t => {
  const { users: [host, a, b, c, d, e, f], rooms } = await players(t, 7);
  const { id: roomId, joinCode } = await createRoom(host);
  rooms.push(roomId);
  const link = new URL("https://example.test/join");
  link.searchParams.set("code", joinCode);
  const code = link.searchParams.get("code")!;
  const second = await joinRoom(code, a);
  assert.equal(second.seat, 2);
  await assert.rejects(joinRoom(joinCode, a), /Already seated/);
  const data = { roomId, userId: b };
  await assert.rejects(prisma.roomMember.create({ data: { ...data, seat: 1 } }), { code: "P2002" });
  for (const seat of [0, 7]) {
    await assert.rejects(prisma.roomMember.create({ data: { ...data, seat } }), /seat_range/);
  }
  for (const id of [b, c, d]) await joinRoom(joinCode, id);
  await friends(host, e);
  const pending = await invite(host, e, { kind: "ROOM", roomId });
  await updateRoster(roomId, { type: "disconnect", userId: a });
  const attempts = await Promise.allSettled([acceptInvite(pending.id, e, settings), joinRoom(code, f)]);
  assert.equal(attempts.filter(r => r.status === "fulfilled").length, 1);
  const loser = attempts[0].status === "fulfilled" ? f : e;
  await assert.rejects(joinRoom(joinCode, loser), /full/);
  await assert.rejects(joinRoom(code, loser), /full/);
  if (loser === f) await friends(host, f);
  const last = loser === e ? pending : await invite(host, f, { kind: "ROOM", roomId });
  await assert.rejects(acceptInvite(last.id, loser, settings), /full/);
  assert.equal((await prisma.gameInvite.findUniqueOrThrow({ where: { id: last.id } })).status, "PENDING");
  const roster = await updateRoster(roomId, { type: "reconnect", userId: a });
  assert.deepEqual(roster.members.map(m => m.seat).sort(), [1, 2, 3, 4, 5, 6]);
  assert.equal(roster.members.find(m => m.userId === a)?.seat, second.seat);
});

test("host grace, friend priority, deterministic seat ties and no automatic restoration", async t => {
  const { users: [host, a, b, c], rooms } = await players(t, 4);
  await friends(host, c);
  await friends(host, b);
  const { id, joinCode } = await createRoom(host);
  rooms.push(id);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const user of [a, b, c]) await joinRoom(joinCode, user);
  await updateRoster(id, { type: "disconnect", userId: host });
  t.mock.timers.tick(9999);
  assert.equal((await updateRoster(id, { type: "reconnect", userId: host })).hostId, host);
  await updateRoster(id, { type: "disconnect", userId: host });
  t.mock.timers.tick(10000);
  const late = await updateRoster(id, { type: "reconnect", userId: host });
  assert.equal(late.hostId, b);
  assert.ok(!late.members.some(m => m.userId === host));
  await joinRoom(joinCode, host);
  assert.equal((await updateRoster(id, { type: "expire" })).hostId, b);
  // Leave b without an eligible friend to exercise the earliest-join fallback.
  await changeFriendship(b, host, "unfriend");
  assert.equal((await updateRoster(id, { type: "leave", userId: b })).hostId, a);
  await updateRoster(id, { type: "disconnect", userId: c });
  await updateRoster(id, { type: "disconnect", userId: host });
  const waiting = await updateRoster(id, { type: "leave", userId: a });
  assert.equal(waiting.hostId, null);
  assert.equal(waiting.closedAt, null);
  await assert.rejects(joinRoom(joinCode, b), /reconnect/);
  assert.equal((await updateRoster(id, { type: "reconnect", userId: c })).hostId, c);
  await updateRoster(id, { type: "disconnect", userId: c });
  t.mock.timers.tick(10000);
  assert.ok((await updateRoster(id, { type: "expire" })).closedAt);
  await assert.rejects(joinRoom(joinCode, a), /closed/);
});

test("fixed participants survive immediate transfer and round-end expiry, closure retains history", async t => {
  const { users: [host, a, b, c], rooms } = await players(t, 4);
  const { id, joinCode } = await createRoom(host);
  rooms.push(id);
  await friends(host, b);
  await joinRoom(joinCode, a);
  await joinRoom(joinCode, b);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const round = await createRound(id, host, settings, settings);
  await assert.rejects(startGame(round.id));
  await countdown(round.id);
  const match = await startGame(round.id);
  await assert.rejects(joinRoom(joinCode, c), /progress/);
  assert.equal((await updateRoster(id, { type: "leave", userId: host })).hostId, b);
  assert.equal((await prisma.game.findUniqueOrThrow({ where: { id: round.id } })).phase, "ACTIVE");
  t.mock.timers.tick(9000);
  assert.equal(+graceDeadline(new Date(), match.game.deadlineAt), +match.game.deadlineAt!);
  const drop = await updateRoster(id, { type: "disconnect", userId: b });
  assert.equal(+drop.members.find(m => m.userId === b)!.reservedUntil!, +match.game.deadlineAt!);
  t.mock.timers.tick(6000);
  assert.equal((await updateRoster(id, { type: "expire" })).hostId, a);
  const finished = await finishGame(match, [
    { userId: host, completion: "DNF" }, { userId: a, completion: "COMPLETED", score: metrics },
    { userId: b, completion: "DNF" },
  ]);
  assert.equal(finished.results.find(r => r.userId === a)?.placement, 1);
  assert.equal(finished.results.find(r => r.userId === b)?.placement, null);
  await joinRoom(joinCode, c);
  const next = await createRound(id, a, { mode: "WORDS", target: 10 }, settings);
  assert.equal(next.roundNumber, 2);
  await countdown(next.id);
  const second = await startGame(next.id);
  const tied = await finishGame(second, [a, c].map(userId => ({ userId, completion: "COMPLETED", score: metrics })));
  assert.deepEqual(tied.results.map(r => r.placement), [1, 1]);
  await updateRoster(id, { type: "leave", userId: c });
  assert.ok((await updateRoster(id, { type: "leave", userId: a })).closedAt);
  assert.equal(await prisma.gameResult.count({ where: { game: { roomId: id } } }), 5);
  const stats = await summary(a, { category: "ROOM" });
  assert.ok("wins" in stats && stats.wins === 2);
});

test("a delayed expiration cannot revive a room or give the host role to a newcomer", async t => {
  const { users: [host, a, b], rooms } = await players(t);
  const { id, joinCode } = await createRoom(host);
  rooms.push(id);
  await joinRoom(joinCode, a);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  await updateRoster(id, { type: "disconnect", userId: host });
  t.mock.timers.tick(10001);
  assert.equal((await joinRoom(joinCode, b)).seat, 1);
  assert.equal((await updateRoster(id, { type: "expire" })).hostId, a);
  await updateRoster(id, { type: "disconnect", userId: a });
  await updateRoster(id, { type: "disconnect", userId: b });
  t.mock.timers.tick(10001);
  await assert.rejects(joinRoom(joinCode, host), /closed/);
  assert.ok((await prisma.room.findUniqueOrThrow({ where: { id } })).closedAt);
});
