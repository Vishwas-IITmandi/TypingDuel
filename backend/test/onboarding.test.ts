import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db.js";
import "./fixtures.js";

const origin = process.env.FRONTEND_ORIGIN || "http://localhost:3000";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function token(sub: string, lifetime = 300, azp = origin) {
  const now = Math.floor(Date.now() / 1000);
  // Clerk's session JWT category distinguishes it from a custom template or machine token.
  const head = encode({ alg: "RS256", typ: "JWT", kid: "fixture", cat: "cl_B7d4PD111AAA" });
  const body = encode({
    iss: "https://fixture.clerk.accounts.dev", sub, azp, sid: "sess_fixture",
    iat: now - 120, nbf: now - 120, exp: now + lifetime,
  });
  const data = head + "." + body;
  return data + "." + sign("RSA-SHA256", Buffer.from(data), privateKey).toString("base64url");
}

test("authenticated player API", async t => {
  const app = createApp({
    publishableKey: "pk_test_" + Buffer.from("fixture.clerk.accounts.dev$").toString("base64"),
    secretKey: "sk_test_fixture",
    jwtKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port;
  const ids = Array.from({ length: 4 }, () => "user_" + randomUUID());
  const [a, b, c, d] = ids.map(id => token(id));
  const unique = randomUUID().slice(0, 8);
  t.after(async () => {
    server.close();
    await prisma.user.deleteMany({ where: { clerkUserId: { in: ids } } });
  });

  async function request(auth?: string, body?: string, from = origin,
    path = body === undefined ? "/api/me" : "/api/onboarding") {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin: from, "Content-Type": "application/json",
        ...(auth && { Authorization: "Bearer " + auth }),
      },
      body,
    });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return { status: response.status, body: await response.json() };
  }
  const claim = (auth: string, username: string) => request(auth, JSON.stringify({ username }));
  const api = (auth: string | undefined, path: string, data?: unknown) =>
    request(auth, JSON.stringify(data), origin, "/api/" + path);

  await t.test("health stays public, only verified sessions can read or claim", async () => {
    assert.deepEqual(await (await fetch(base + "/health")).json(), { status: "ok" });
    for (const bad of [undefined, "bad", token(ids[0], -60), token(ids[0], 300, "https://other.test"), a + "x"]) {
      assert.equal((await request(bad)).status, 401);
    }
    assert.equal((await request(undefined, "{}")).status, 401);
    assert.equal((await request(a, undefined, "https://other.test")).status, 403);
    assert.deepEqual(await request(a), { status: 200, body: { player: null } });
    assert.equal((await api(a, "friends")).status, 403);
    assert.equal((await api(undefined, "profile")).status, 401);
  });

  await t.test("strict JSON, no forged IDs, ASCII and length limits", async () => {
    for (const name of ["", "ab", "a".repeat(21), "@@user", "a b", "café", "Key", "a-b"]) {
      assert.equal((await claim(a, name)).status, 400);
    }
    for (const data of ["{", "{}", JSON.stringify({ username: unique, clerkUserId: ids[1] })]) {
      assert.equal((await request(a, data)).status, 400);
    }
    assert.equal((await request(a)).body.player, null);
  });

  await t.test("case variants compete for one tag, retries are idempotent", async () => {
    const tag = "p_" + unique;
    const claims = await Promise.all([claim(a, " @" + tag.toUpperCase() + " "), claim(b, tag)]);
    assert.deepEqual(claims.map(x => x.status).sort(), [201, 409]);
    const [winner, loser] = claims[0].status === 201 ? [a, b] : [b, a];
    const expected = { player: { tag, displayName: tag, avatarRef: null } };
    assert.deepEqual(await request(winner), { status: 200, body: expected });
    assert.deepEqual(await claim(winner, tag), { status: 200, body: expected });
    assert.deepEqual((await claim(loser, tag)).body, { error: "username_taken" });
    assert.equal((await request(loser)).body.player, null);
    assert.equal((await claim(loser, unique.padEnd(20, "_"))).status, 201);
  });

  await t.test("one account cannot reserve two tags or rename itself", async () => {
    const names = ["x" + unique, "y" + unique];
    const results = await Promise.all(names.map(name => claim(c, name)));
    assert.deepEqual(results.map(x => x.status).sort(), [201, 409]);
    const lost = results.findIndex(x => x.status === 409);
    assert.deepEqual(results[lost].body, { error: "already_onboarded" });
    assert.equal((await request(c)).body.player.tag, names[1 - lost]);
    const duplicate = await Promise.all([claim(d, names[lost]), claim(d, names[lost])]);
    assert.deepEqual(duplicate.map(x => x.status).sort(), [200, 201]);
  });

  await t.test("friendship actions, private lists and profile access follow the session", async t => {
    const me = (await request(a)).body.player;
    const other = (await request(b)).body.player;
    const path = "profile/@" + other.tag.toUpperCase();
    const act = (token: string, action: string, tag = token === a ? other.tag : me.tag) =>
      api(token, "friends", { action, tag });
    const users = await prisma.user.findMany({ where: { clerkUserId: { in: ids } }, select: { id: true } });
    const group = { in: users.map(user => user.id) };
    t.after(async () => {
      await prisma.friendship.deleteMany({ where: { lowUserId: group, highUserId: group } });
      await prisma.userBlock.deleteMany({ where: { blockerId: group, blockedId: group } });
    });
    assert.equal((await api(a, "profile/absent_" + unique)).status, 404);
    assert.equal((await api(a, "profile/a-b")).status, 400);
    assert.equal((await api(a, "friends", { actor: c, tag: me.tag, action: "accept" })).status, 400);
    assert.equal((await act(a, "request", me.tag)).status, 400);
    assert.deepEqual((await api(a, path)).body, { player: other, relationship: "none", stats: null });
    assert.equal((await act(a, "request")).status, 200);
    assert.equal((await act(b, "request")).status, 409);
    assert.equal((await act(a, "accept")).status, 409);
    assert.equal((await api(a, path)).body.relationship, "outgoing");
    assert.deepEqual((await api(b, "friends")).body.incoming, [me]);
    assert.deepEqual((await api(a, "friends")).body.outgoing, [other]);
    assert.equal((await act(a, "cancel")).status, 200);
    assert.equal((await act(b, "accept")).status, 409);
    await act(b, "request");
    assert.equal((await act(a, "decline")).status, 200);
    await act(a, "request");
    assert.equal((await act(b, "accept")).status, 200);
    assert.deepEqual((await api(a, "friends")).body.friends, [other]);
    assert.deepEqual((await api(a, path)).body.stats.headToHead, { wins: 0, draws: 0, losses: 0 });
    assert.equal((await api(c, path)).body.stats, null);
    await act(b, "unfriend");
    assert.equal((await api(a, path)).body.stats, null);
    await act(a, "block");
    assert.deepEqual((await api(a, "friends")).body.blocked, [other]);
    assert.deepEqual((await api(b, "friends")).body.blocked, []);
    assert.equal((await act(b, "request")).status, 409);
    await act(b, "block");
    await act(a, "unblock");
    assert.equal((await act(a, "request")).status, 409);
    await act(b, "unblock");
    assert.equal((await api(a, path)).body.relationship, "none");
  });

  await t.test("signed-in solo saves are local, private, idempotent and retry-aware", async t => {
    const run = {
      id: randomUUID(), seed: 123, isRetry: false, mode: "TIME", target: 15,
      elapsedMs: 15000, netWpm: 72, rawWpm: 80, consistency: 85,
      attempts: 100, mistakes: 10, correct: 90, incorrect: 10, extra: 0, missed: 0,
    };
    const replay = { ...run, id: randomUUID(), isRetry: true, netWpm: 80 };
    const group = { in: [run.id, replay.id] };
    t.after(async () => {
      await prisma.gameResult.deleteMany({ where: { gameId: group } });
      await prisma.game.deleteMany({ where: { id: group } });
    });
    for (const bad of [{ userId: ids[0] }, { verification: "SERVER_VERIFIED" }, { mistakes: 101 },
      { elapsedMs: 1 }, { target: 10 }, { rawWpm: 20 }, { seed: -1 }]) {
      assert.equal((await api(a, "solo", { ...run, ...bad })).status, 400);
    }
    assert.equal((await api(a, "solo", run)).status, 200);
    assert.equal((await api(a, "solo", run)).status, 200);
    assert.equal((await api(b, "solo", run)).status, 409);
    assert.equal((await api(a, "solo", replay)).status, 200);
    const profile = (await api(a, "profile")).body;
    assert.deepEqual(profile.stats.solo, { plays: 2, completed: 2, averageWpm: 76, averageAccuracy: 90 });
    assert.deepEqual(profile.stats.bests, [
      { category: "SOLO", mode: "TIME", target: 15, netWpm: 72, accuracy: 90 },
    ]);
    assert.equal((await api(c, "profile/" + profile.player.tag)).body.stats, null);
  });
});
