import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../src/db.js";
import { changeFriendship as change, findPlayer, normalizeTag } from "../src/social.js";
import { acceptInvite, invite } from "../src/invites.js";
import { createRoom, updateRoster } from "../src/rooms.js";
import { players, settings } from "./fixtures.js";

const duel = { kind: "DUEL", mode: "WORDS", target: 25 } as const;

test("exact normalized tags, explicit recipient consent and permanent identity", async t => {
  const { users: [a, b] } = await players(t);
  const tag = "player-" + a;
  await prisma.user.update({ where: { id: a }, data: { tag } });
  assert.equal((await findPlayer("@" + tag.toUpperCase()))?.id, a);
  assert.equal(await findPlayer(tag.slice(1)), null);
  await assert.rejects(prisma.user.update({
    where: { id: b }, data: { tag: normalizeTag("@" + tag.toUpperCase()) },
  }), { code: "P2002" });
  await assert.rejects(change(a, a, "request"), /yourself/);
  await assert.rejects(invite(a, b, duel), /Friends only/);
  await change(a, b, "request");
  await assert.rejects(change(a, b, "request"), { code: "P2002" });
  await assert.rejects(change(b, a, "request"), { code: "P2002" });
  await assert.rejects(change(a, b, "accept"), /Invalid request/);
  await assert.rejects(change(b, a, "cancel"), /Invalid request/);
  await change(a, b, "cancel");
  await change(a, b, "request");
  await change(b, a, "decline");
  await change(b, a, "request");
  await change(a, b, "accept");
  await prisma.user.update({ where: { id: a }, data: { tag: a } });
  const pending = await invite(a, b, duel);
  await change(b, a, "unfriend");
  assert.equal((await prisma.gameInvite.findUniqueOrThrow({ where: { id: pending.id } })).status, "CANCELLED");
  await assert.rejects(invite(a, b, duel), /Friends only/);
});

test("independent blocks serialize with acceptance, remove requests and cancel both invite directions", async t => {
  const { users: [a, b], rooms } = await players(t);
  await change(a, b, "request");
  const [, block] = await Promise.allSettled([change(b, a, "accept"), change(a, b, "block")]);
  assert.equal(block.status, "fulfilled");
  assert.equal(await prisma.friendship.count({ where: { requestedById: a } }), 0);
  await change(a, b, "unblock");
  await change(a, b, "request");
  await change(b, a, "accept");
  const second = await invite(b, a, duel);
  const room = await createRoom(a);
  rooms.push(room.id);
  const first = await invite(a, b, { kind: "ROOM", roomId: room.id });
  await assert.rejects(acceptInvite(second.id, a, settings), /seated/);
  await change(a, b, "block");
  await change(b, a, "block");
  assert.equal(await prisma.gameInvite.count({
    where: { id: { in: [first.id, second.id] }, status: "CANCELLED" },
  }), 2);
  await change(a, b, "unblock");
  await assert.rejects(change(a, b, "request"), /Blocked/);
  await assert.rejects(change(b, a, "request"), /Blocked/);
  await assert.rejects(invite(b, a, duel), /Blocked/);
  await change(b, a, "unblock");
  await assert.rejects(invite(a, b, duel), /Friends only/);
  await change(a, b, "request");
  await change(b, a, "block");
  assert.equal(await prisma.friendship.count({ where: { requestedById: a } }), 0);
});

test("strict invite deadlines, authorization, single acceptance and closure", async t => {
  const { users: [a, b], rooms } = await players(t);
  await change(a, b, "request");
  await change(b, a, "accept");
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const kind of ["DUEL", "ROOM"] as const) {
    const room = kind === "ROOM" ? await createRoom(a) : null;
    if (room) rooms.push(room.id);
    const target = kind === "DUEL" ? duel : { kind, roomId: room!.id };
    const expired = await invite(a, b, target);
    const ttl = kind === "DUEL" ? 60000 : 300000;
    assert.equal(+expired.expiresAt - +expired.createdAt, ttl);
    t.mock.timers.tick(ttl);
    await assert.rejects(acceptInvite(expired.id, b, settings), /unavailable/);
    const valid = await invite(a, b, target);
    await assert.rejects(acceptInvite(valid.id, a, settings), /Recipient only/);
    t.mock.timers.tick(ttl - 1);
    const attempts = await Promise.allSettled([acceptInvite(valid.id, b, settings), acceptInvite(valid.id, b, settings)]);
    assert.equal(attempts.filter(r => r.status === "fulfilled").length, 1);
    const accepted = await prisma.gameInvite.findUniqueOrThrow({ where: { id: valid.id } });
    assert.equal(accepted.status, "ACCEPTED");
    assert.equal(Boolean(accepted.acceptedGameId), kind === "DUEL");
    if (room) {
      for (const userId of [a, b]) await updateRoster(room.id, { type: "leave", userId });
    } else {
      await prisma.gameInvite.delete({ where: { id: accepted.id } });
      await prisma.game.delete({ where: { id: accepted.acceptedGameId! } });
    }
  }
  const room = await createRoom(a);
  rooms.push(room.id);
  const pending = await invite(a, b, { kind: "ROOM", roomId: room.id });
  await updateRoster(room.id, { type: "leave", userId: a });
  await assert.rejects(acceptInvite(pending.id, b, settings), /closed/);
  assert.equal((await prisma.gameInvite.findUniqueOrThrow({ where: { id: pending.id } })).status, "CANCELLED");
});
