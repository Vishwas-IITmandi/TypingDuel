import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { prisma } from "../src/db.js";
import { Live } from "../src/duel/live.js";
import { command, event, type Event, type Preset, type RoomView } from "../src/duel/wire.js";
import { changeFriendship } from "../src/social.js";
import { createRoom, joinRoom } from "../src/rooms.js";
import { invite, acceptInvite } from "../src/invites.js";
import { personalBests, sharedResults, summary } from "../src/stats.js";
import { players, settings } from "./fixtures.js";

async function setup(t: TestContext, count = 3) {
  const { users, rooms } = await players(t, count);
  const live = new Live(async () => {});
  const people = users.map(id => {
    const tag = "room_" + id.slice(0, 8);
    let view: RoomView | null = null;
    const events: Event[] = [];
    const peer = { id, tag, send(data: Event) {
      const value = event.parse(data);
      if (value.type === "room") view = value.room;
      events.push(value);
    } };
    function send(message: object) {
      const action = command.parse(message);
      if (action.type === "auth" || action.type === "sync") throw new Error();
      return live.receive(peer, action, Date.now());
    }
    const lobby = () => ({ id: view!.id, revision: view!.revision });
    return {
      ...peer, peer, events, send, lobby, room: () => view!, race: () => view!.race!,
      ready: () => send({ ...lobby(), type: "roomReady", ready: true }),
      preset: (preset: Preset) => send({ ...lobby(), type: "roomPreset", preset }),
      leave: () => send({ ...lobby(), type: "leaveRoom" }),
      start: () => send({ ...lobby(), type: "roomStart" }),
      back: () => send({ type: "lobby", id: view!.id, gameId: view!.standings!.id }),
      key: (key: string, seq: number) => send({ type: "key", id: view!.race!.id, seq, key }),
    };
  });
  for (const p of people) {
    await prisma.user.update({ where: { id: p.id }, data: { tag: p.tag } });
    await live.connect(p.peer);
  }
  const [host] = people;
  await host.send({ type: "createRoom" });
  const { id, code } = host.room();
  rooms.push(id);
  const join = { type: "joinRoom", code };
  return { live, people, id, join };
}

test("locked membership, blocked joins, room invitations and cancellation before start", async t => {
  const { live, people: [a, b, c, outside], id, join } = await setup(t, 4);
  await changeFriendship(b.id, c.id, "block");
  await b.send(join);
  await c.send(join);
  assert.equal(c.room(), null);
  await changeFriendship(b.id, c.id, "unblock");
  await changeFriendship(a.id, c.id, "request");
  await changeFriendship(c.id, a.id, "accept");
  await a.send({ type: "roomInvite", id, tag: c.tag });
  const mail = c.events.at(-1);
  assert.ok(mail?.type === "inbox" && mail.incoming && !mail.incoming.preset);
  await c.send({ type: "accept", id: mail.incoming.id });
  assert.equal(c.room().members.length, 3);
  await b.preset({ mode: "TIME", target: 60 });
  assert.equal(b.room().preset.target, 30);
  await b.ready();
  await c.ready();
  await b.start();
  assert.equal(a.race(), null);
  const old = a.lobby();
  await a.preset({ mode: "WORDS", target: 10 });
  await b.send({ ...old, type: "roomReady", ready: true });
  assert.ok(a.room().members.every(m => !m.ready));
  await a.start();
  assert.equal(a.race(), null);
  await b.ready();
  await c.ready();
  await Promise.all([a.start(), a.start()]);
  assert.equal(b.race().phase, "COUNTDOWN");
  await outside.send(join);
  assert.equal(outside.room(), null);
  await live.rooms.disconnect(a.peer);
  assert.equal(b.race(), null);
  assert.equal(await prisma.game.count({ where: { roomId: id } }), 0);
  await live.connect(a.peer);
  await a.leave();
  assert.equal(b.room().host, c.tag);
  assert.ok(c.room().members.every(m => !m.ready));
  await b.leave();
  await c.leave();
  await outside.send(join);
  assert.equal(outside.room(), null);
});

test("six racers, private reconnect, finished departure, replay, repeat rounds and all DNFs", async t => {
  const { live, people, id, join } = await setup(t, 7);
  const [a, b, c, d, e, f, viewer] = people;
  for (const player of people.slice(1)) await player.send(join);
  assert.equal(viewer.room(), null);
  assert.equal(a.room().members.length, 6);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  await a.preset({ mode: "WORDS", target: 10 });
  for (const player of [b, c, d, e, f]) await player.ready();
  await a.start();
  const original = a.race();
  assert.deepEqual(original.words, f.race().words);
  await a.key("!", 1);
  t.mock.timers.tick(3100);
  await a.key("!", 1);
  await a.key("!", 1);
  await live.rooms.disconnect(a.peer);
  t.mock.timers.tick(9999);
  await live.connect(a.peer);
  assert.equal(a.race().seq, 1);
  assert.deepEqual(a.race().typed, ["!"]);
  assert.deepEqual(b.race().typed, [""]);
  await a.key("Backspace", 2);
  let seq = 2;
  for (const key of original.words.join(" ")) await a.key(key, ++seq);
  assert.ok(a.race().elapsed);
  await a.leave();
  for (const player of [c, d, e, f]) await player.leave();
  assert.equal(b.race().phase, "ACTIVE");
  t.mock.timers.tick(180000);
  await b.key("x", 1);
  const board = b.room().standings!;
  assert.equal(board.rows.length, 6);
  assert.equal(board.rows[0].tag, a.tag);
  assert.ok(board.rows[0].accuracy! < 100);
  assert.ok(board.rows.slice(1).every(r => r.placement === null));
  assert.deepEqual(await sharedResults(viewer.id, original.id), []);
  assert.equal((await personalBests(a.id, "ROOM")).length, 1);
  await viewer.send(join);
  assert.equal(viewer.room().standings, null);
  await b.back();
  await viewer.ready();
  await b.start();
  assert.equal(b.room().code, join.code);
  assert.equal(b.room().round, 2);
  t.mock.timers.tick(183000);
  await b.key("x", 1);
  assert.ok(b.room().standings!.rows.every(r => r.placement === null));
  const games = await prisma.game.findMany({ where: { roomId: id } });
  assert.equal(games.length, 2);
  assert.notEqual(games[0].seed, games[1].seed);
  assert.equal((await summary(b.id, { category: "ROOM" })).plays, 2);
  await b.leave();
  await viewer.leave();
});

test("all presets, timed ties, capped grace and admission between rounds", async t => {
  const { live, people: [a, b, c], join } = await setup(t);
  await b.send(join);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const presets: Preset[] = [
    { mode: "TIME", target: 15 }, { mode: "TIME", target: 30 }, { mode: "TIME", target: 60 },
    { mode: "WORDS", target: 10 }, { mode: "WORDS", target: 25 }, { mode: "WORDS", target: 50 },
  ];
  for (const preset of presets) {
    await a.preset(preset);
    await b.ready();
    await a.start();
    const race = a.race();
    assert.deepEqual(race.words, b.race().words);
    const duration = (preset.mode === "WORDS" ? 180 : preset.target) * 1000;
    assert.equal(race.deadline - race.start, duration);
    assert.equal(race.words.length, preset.mode === "WORDS" ? preset.target : 1500);
    t.mock.timers.tick(3100);
    await a.key(race.words[0][0], 1);
    await b.key(race.words[0][0], 1);
    t.mock.timers.tick(duration - 100);
    await a.key("!", 2);
    const rows = a.room().standings!.rows;
    if (preset.mode === "TIME") {
      assert.deepEqual(rows.map(r => r.placement), [1, 1]);
      assert.ok(rows.every(r => r.accuracy === 100));
    } else assert.ok(rows.every(r => r.placement === null));
    await a.back();
    await b.back();
  }
  await a.preset({ mode: "TIME", target: 15 });
  await b.ready();
  await a.start();
  t.mock.timers.tick(17000);
  await live.rooms.disconnect(a.peer);
  assert.equal(b.room().members[0].reservedUntil, b.race().deadline);
  t.mock.timers.tick(1000);
  await live.connect(a.peer);
  assert.equal(a.room(), null);
  assert.equal(b.room().host, b.tag);
  assert.equal(b.room().standings!.rows.find(row => row.tag === a.tag)?.placement, null);
  await c.send(join);
  assert.equal(c.room().standings, null);
  await b.leave();
  assert.equal(c.room().host, c.tag);
  await c.leave();
});

test("a room and a duel share one inbox, admission retries and a departing sender cancels", async t => {
  const { people: [a, b, c, d], join, id } = await setup(t, 4);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const sender of [a, d]) {
    await changeFriendship(sender.id, c.id, "request");
    await changeFriendship(c.id, sender.id, "accept");
  }
  await b.send(join);
  const incoming = () => c.events.filter(e => e.type === "inbox").at(-1)?.incoming;
  const invitation = { type: "roomInvite", id, tag: c.tag };
  await a.send(invitation);
  const first = incoming()!;
  assert.equal(first.preset, null);
  await d.send({ type: "challenge", tag: c.tag, preset: { mode: "TIME", target: 15 } });
  assert.equal(incoming()?.id, first.id);
  await b.ready();
  await a.start();
  await c.send({ type: "accept", id: first.id });
  assert.equal(c.room(), null);
  assert.equal(incoming()?.id, first.id);
  await b.leave();
  await c.send({ type: "accept", id: first.id });
  assert.equal(c.room().id, id);
  await c.leave();
  const duel = incoming()!;
  assert.equal(duel.preset?.target, 15);
  await c.send({ type: "reject", id: duel.id });
  await b.send(join);
  await a.send(invitation);
  assert.ok(incoming());
  await a.leave();
  assert.equal(incoming(), null);
  await b.leave();
});

test("simultaneous room, create and duel acceptance admit one player once", async t => {
  const { users: [a, b, c], rooms } = await players(t);
  await changeFriendship(a, b, "request");
  await changeFriendship(b, a, "accept");
  const challenge = await invite(a, b, { kind: "DUEL", mode: "TIME", target: 15 });
  const room = await createRoom(c);
  rooms.push(room.id);
  const attempts = await Promise.allSettled([
    acceptInvite(challenge.id, b, settings), joinRoom(room.joinCode, b),
    createRoom(b).then(created => rooms.push(created.id)),
  ]);
  assert.equal(attempts.filter(r => r.status === "fulfilled").length, 1);
});

test("restart abandons unscored games, preserves preset and never renews an earlier expiry", async t => {
  const { live, people: [a, b], id, join } = await setup(t, 2);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  await b.send(join);
  await a.preset({ mode: "TIME", target: 60 });
  await b.ready();
  await a.start();
  t.mock.timers.tick(3000);
  await b.key("y", 1);
  await live.rooms.disconnect(a.peer);
  t.mock.timers.tick(5000);
  await live.rooms.stop();
  const restarted = new Live(async () => {});
  await restarted.rooms.recover([id]);
  t.mock.timers.tick(5000);
  await restarted.connect(b.peer);
  await restarted.connect(a.peer);
  assert.equal(a.room(), null);
  assert.equal(b.room().host, b.tag);
  assert.equal(b.room().preset.target, 60);
  assert.equal(b.race(), null);
  assert.equal(await prisma.game.count({ where: { roomId: id } }), 0);
  await restarted.rooms.handle(b.peer, { ...b.lobby(), type: "leaveRoom" }, Date.now());
});
