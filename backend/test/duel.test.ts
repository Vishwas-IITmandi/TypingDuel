import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test, { type TestContext } from "node:test";
import { WebSocket } from "ws";
import { prisma } from "../src/db.js";
import { countdown, startGame } from "../src/games.js";
import { acceptInvite, closeChallenge, expireChallenges, invite } from "../src/invites.js";
import { changeFriendship } from "../src/social.js";
import { headToHead } from "../src/stats.js";
import { attachSockets, type Peer } from "../src/duel/socket.js";
import { Live } from "../src/duel/live.js";
import { abandon, Match, versions } from "../src/duel/match.js";
import { Racer } from "../src/duel/score.js";
import { command, event, type Event, type GameView, type Preset } from "../src/duel/wire.js";
import { players } from "./fixtures.js";

const words = { kind: "DUEL", mode: "WORDS", target: 10 } as const;
async function setup(t: TestContext) {
  const { users } = await players(t);
  const peers = users.map(id => {
    const events: Event[] = [];
    const tag = "duel_" + id.slice(0, 8);
    const send = (data: Event) => { events.push(event.parse(data)); };
    return { id, tag, send, events };
  });
  for (const { id, tag } of peers) {
    await prisma.user.update({ where: { id }, data: { tag, clerkUserId: "user_" + tag } });
  }
  const [a, b] = users;
  await changeFriendship(a, b, "request");
  await changeFriendship(b, a, "accept");
  return peers;
}

test("real sockets authenticate before subscribing, isolate players and reject invalid frames", async t => {
  const [a, b, c] = await setup(t);
  const server = createServer();
  const live = new Live(async () => {});
  const sockets = attachSockets(server, live, async token => ({
    session: token, user: "user_" + token, expires: Date.now() + (token === "expired" ? -1 : 60000),
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  t.after(() => {
    sockets.clients.forEach(ws => ws.terminate());
    sockets.close();
    server.close();
  });
  const url = "ws://127.0.0.1:" + address.port + "/duel";
  await once(new WebSocket(url, { origin: "https://wrong.example" }), "error");
  async function open() {
    const ws = new WebSocket(url, { origin: process.env.FRONTEND_ORIGIN || "http://localhost:3000" });
    await once(ws, "open");
    return ws;
  }
  async function refused(data: unknown, code: number) {
    const ws = await open();
    ws.send(JSON.stringify(data));
    assert.equal((await once(ws, "close"))[0], code);
  }
  await refused({ type: "sync", sent: 0 }, 4401);
  await refused({ type: "auth", token: "expired" }, 4401);
  await refused({ type: "auth", token: a.tag, forged: 1 }, 4400);
  async function login(peer: Peer) {
    const ws = await open();
    const events: Event[] = [];
    ws.on("message", data => events.push(event.parse(JSON.parse(data.toString()))));
    ws.send(JSON.stringify({ type: "auth", token: peer.tag }));
    await t.waitFor(() => assert.ok(events.some(e => e.type === "inbox")));
    return { ws, events };
  }
  const one = await login(a), two = await login(b), viewer = await login(c);
  await refused({ type: "auth", token: a.tag }, 4409);
  one.ws.send(JSON.stringify({ type: "challenge", tag: b.tag, preset: { mode: "WORDS", target: 10 } }));
  await t.waitFor(() => assert.ok(two.events.some(e => e.type === "inbox" && e.incoming)));
  const inbox = two.events.at(-1);
  assert.ok(inbox?.type === "inbox" && inbox.incoming);
  const accept = JSON.stringify({ type: "accept", id: inbox.incoming.id });
  viewer.ws.send(accept);
  await t.waitFor(() => assert.equal(viewer.events.at(-1)?.type, "notice"));
  two.ws.send(accept);
  await t.waitFor(() => assert.ok(one.events.some(e => e.type === "game")));
  const waiting = one.events.find(e => e.type === "game")!;
  assert.equal(waiting.phase, "WAITING");
  viewer.ws.send(JSON.stringify({ type: "quit", id: waiting.id }));
  one.ws.send(JSON.stringify({ type: "quit", id: waiting.id }));
  await t.waitFor(() => assert.ok(two.events.some(e => e.type === "cancelled")));
  assert.ok(!viewer.events.some(e => e.type === "game" || e.type === "result"));
  assert.equal(await prisma.game.count({ where: { id: waiting.id } }), 0);
  one.ws.send(JSON.stringify({ type: "auth", token: b.tag }));
  assert.equal((await once(one.ws, "close"))[0], 4401);
  for (const ws of [two.ws, viewer.ws]) { ws.close(); await once(ws, "close"); }
  await live.inbox.refresh();
});

test("crossed challenges, competing accept/reject/cancel, blocked pairs and strict cutoff", async t => {
  const [a, b, c] = (await setup(t)).map(p => p.id);
  await assert.rejects(invite(a, c, words), /Friends/);
  await changeFriendship(a, c, "request");
  await changeFriendship(c, a, "accept");
  const crossed = await Promise.allSettled([invite(a, b, words), invite(b, a, words)]);
  assert.equal(crossed.filter(r => r.status === "fulfilled").length, 1);
  const row = await prisma.gameInvite.findFirstOrThrow({ where: { senderId: { in: [a, b] } } });
  await assert.rejects(closeChallenge(row.id, row.senderId, "reject"));
  await assert.rejects(closeChallenge(row.id, row.recipientId, "cancel"));
  const race = await Promise.allSettled([
    acceptInvite(row.id, row.recipientId, versions), closeChallenge(row.id, row.senderId, "cancel"),
    closeChallenge(row.id, row.recipientId, "reject"),
  ]);
  assert.equal(race.filter(r => r.status === "fulfilled").length, 1);
  const winner = await prisma.gameInvite.findUniqueOrThrow({ where: { id: row.id } });
  if (winner.acceptedGameId) await abandon(winner.acceptedGameId);

  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const ttl of [60000, 60001, 59999]) {
    const pending = await invite(a, b, words);
    await assert.rejects(invite(a, c, words), /pending/);
    const competing = await invite(c, a, words);
    t.mock.timers.tick(ttl);
    if (ttl >= 60000) {
      await assert.rejects(acceptInvite(pending.id, b, versions), /unavailable/);
      await expireChallenges(new Date(), [a, c]);
    } else {
      const game = await acceptInvite(pending.id, b, versions);
      await assert.rejects(invite(c, a, words), /playing/);
      await abandon(game.acceptedGameId!);
    }
    const other = await prisma.gameInvite.findUniqueOrThrow({ where: { id: competing.id } });
    assert.equal(other.status, ttl < 60000 ? "CANCELLED" : "EXPIRED");
  }
  const blocked = await invite(a, b, words);
  await changeFriendship(b, a, "block");
  await assert.rejects(acceptInvite(blocked.id, b, versions), /Blocked/);
});

test("all presets, scheduled start, input sequence, corrections, timeouts, grace and atomic results", async t => {
  const [a, b] = await setup(t);
  const peers = new Map([a, b].map(p => [p.id, p]));
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  async function start(preset: Preset) {
    const invitation = await invite(a.id, b.id, { kind: "DUEL", ...preset });
    const accepted = await acceptInvite(invitation.id, b.id, versions);
    const game = accepted.acceptedGame!;
    const racers = [a, b].map(p => new Racer(p.id, p.tag));
    const round = new Match(game, racers, peers, () => {});
    const id = game.id;
    await round.run(a.id, { type: "ready", id });
    await round.run(b.id, { type: "ready", id });
    const view = a.events.at(-1) as GameView;
    assert.equal(view.phase, "COUNTDOWN");
    assert.equal(view.start, Date.now() + 3000);
    assert.deepEqual(view.words, (b.events.at(-1) as GameView).words);
    const key = (who: Peer, seq: number, key: string) => round.run(who.id, { type: "key", id, seq, key });
    await key(a, 1, "x");
    assert.equal(racers[0].seq, 0);
    t.mock.timers.tick(3123);
    await round.run("", { type: "tick" });
    const active = a.events.at(-1) as GameView;
    assert.equal(active.start, view.start);
    assert.equal(active.deadline! - active.start!, preset.mode === "TIME" ? preset.target * 1000 : 180000);
    return { id, racers, round, key, view: active };
  }
  for (const target of [15, 30, 60] as const) {
    const { id, racers, round, key, view } = await start({ mode: "TIME", target });
    await key(a, 1, view.words[0][0]);
    if (target === 15) await key(b, 1, view.words[0][0]);
    await key(a, 1, "x");
    await key(a, 3, "x");
    assert.equal(racers[0].seq, 1);
    await round.run(a.id, { type: "drop" });
    t.mock.timers.tick(9999);
    await round.run(a.id, { type: "join" });
    assert.equal((a.events.at(-1) as GameView).typed[0], view.words[0][0]);
    if (target === 30) {
      await round.run(b.id, { type: "drop" });
      t.mock.timers.tick(10000);
    } else {
      t.mock.timers.tick(view.deadline! - Date.now() - 1);
      if (target === 60) await round.run(b.id, { type: "drop" });
      t.mock.timers.tick(1);
    }
    await key(a, 2, "x");
    await round.run("", { type: "tick" });
    const results = await prisma.gameResult.findMany({ where: { gameId: id } });
    assert.equal(results.length, 2);
    assert.equal(racers[0].seq, 1);
    assert.equal(results.find(r => r.userId === b.id)?.completion, target === 15 ? "COMPLETED" : "FORFEIT");
    if (target === 15) assert.ok(results.every(r => r.outcome === "DRAW"));
  }
  for (const target of [10, 25, 50] as const) {
    const { id, racers, round, key, view } = await start({ mode: "WORDS", target });
    assert.equal(view.words.length, target);
    if (target === 50) {
      t.mock.timers.tick(180000);
      await round.run("", { type: "tick" });
    } else {
      await key(a, 1, "!");
      await key(a, 2, " ");
      assert.deepEqual(racers[0].typed, ["!"]);
      await key(a, 3, "Backspace");
      let seq = 3;
      for (const char of view.words.join(" ")) await key(a, ++seq, char);
      await round.run(a.id, { type: "drop" });
      if (target === 10) await round.run(b.id, { type: "quit", id });
      else {
        seq = 0;
        for (const char of view.words.join(" ")) await key(b, ++seq, char);
      }
    }
    const scores = await prisma.gameResult.findMany({ where: { gameId: id } });
    assert.equal(scores.length, 2);
    if (target === 50) assert.ok(scores.every(r => r.completion === "DNF" && r.outcome === null));
    else {
      const score = scores.find(r => r.userId === a.id)!;
      assert.equal(score.mistakes, 2);
      assert.equal(score.elapsedMs, 123);
      assert.equal(score.outcome, target === 10 ? "WIN" : "LOSS");
    }
  }
  assert.deepEqual(await headToHead(a.id, b.id), { wins: 3, losses: 1, draws: 1 });
  assert.equal(command.safeParse({ type: "key", id: a.id, seq: 1, key: "abc", wpm: 400 }).success, false);
});

test("queued invites survive reconnect, interruptions are unscored and only one rematch can be pending", async t => {
  const [a, b, c] = await setup(t);
  await changeFriendship(c.id, b.id, "request");
  await changeFriendship(b.id, c.id, "accept");
  const live = new Live(async () => {});
  await live.connect(a);
  await live.connect(c);
  const send = (peer: Peer, action: Parameters<Live["receive"]>[1]) => live.receive(peer, action, Date.now());
  const first = await invite(a.id, b.id, words);
  const second = await invite(c.id, b.id, words);
  await live.connect(b);
  function incoming() {
    const inbox = b.events.filter(e => e.type === "inbox").at(-1);
    assert.ok(inbox?.type === "inbox");
    return inbox.incoming;
  }
  assert.equal(incoming()?.id, first.id);
  await send(b, { type: "reject", id: first.id });
  assert.equal(incoming()?.id, second.id);
  live.disconnect(b);
  await live.inbox.refresh();
  await live.connect(b);
  assert.equal(incoming()?.expires, +second.expiresAt);
  await changeFriendship(c.id, b.id, "unfriend");
  await live.inbox.refresh();
  assert.equal(incoming(), null);

  const challenge = await invite(a.id, b.id, words);
  await send(b, { type: "accept", id: challenge.id });
  const id = a.events.filter(e => e.type === "game").at(-1)!.id;
  await send(a, { type: "ready", id });
  await send(b, { type: "ready", id });
  // Exercise an actual three-second timer without a fake global clock.
  await t.waitFor(() => assert.ok(b.events.some(e => e.type === "game" && e.phase === "ACTIVE")), { timeout: 6000 });
  await send(a, { type: "key", id, seq: 1, key: "x" });
  live.disconnect(a);
  await live.connect(a, id);
  const recovered = a.events.filter(e => e.type === "game").at(-1);
  assert.ok(recovered?.type === "game" && recovered.seq === 1 && recovered.typed[0] === "x");
  await send(b, { type: "quit", id });
  await Promise.all([a, b, c].map(p => send(p, { type: "rematch", id })));
  const pending = await prisma.gameInvite.findMany({
    where: { status: "PENDING", senderId: { in: [a.id, b.id, c.id] } },
  });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].mode, words.mode);
  assert.equal(pending[0].target, words.target);
  const rematch = await acceptInvite(pending[0].id, pending[0].recipientId, versions);
  await countdown(rematch.acceptedGameId!);
  await startGame(rematch.acceptedGameId!);
  const restarted = new Live(async () => {
    await abandon(rematch.acceptedGameId!);
    await abandon(id);
  });
  await restarted.connect(c, id);
  assert.ok(!c.events.some(e => e.type === "result"));
  await restarted.connect(b, id);
  assert.ok(b.events.some(e => e.type === "result" && e.me.outcome === "LOSS"));
  await restarted.connect(a, rematch.acceptedGameId!);
  assert.ok(a.events.some(e => e.type === "cancelled" && e.id === rematch.acceptedGameId));
  assert.deepEqual(await headToHead(a.id, b.id), { wins: 1, losses: 0, draws: 0 });
  await live.inbox.refresh();
});
