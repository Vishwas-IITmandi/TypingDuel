import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";
import { clerk, clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { prisma } from "../../backend/dist/db.js";
import { Live } from "../../backend/dist/duel/live.js";
import { attachSockets } from "../../backend/dist/duel/socket.js";
import { changeFriendship } from "../../backend/dist/social.js";

const { WebSocket } = createRequire(new URL("../../backend/package.json", import.meta.url))("ws");
export const home = "http://localhost:3000/";
export const button = (page, name) => page.getByRole("button", { name, exact: true });
export const capture = async (page, name) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
  if (process.env.DUEL_SCREENSHOTS || process.env.ROOM_SCREENSHOTS) await page.screenshot({ path: "coverage/" + (process.env.ROOM_SCREENSHOTS ? "room-" : "duel-") + name + ".png" });
};

// Run with the built backend and both local servers. Verify a real Clerk socket,
// then route each browser's duel traffic to a distinct temporary local player.
// Never forward a Clerk token to the fixture server or write to the test account.
export async function multiplayer(t, count = 2) {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL).hostname));
  assert.notEqual(process.env.NODE_ENV, "production");
  const emailAddress = process.env.CLERK_TEST_EMAIL;
  assert.match(emailAddress ?? "", /\+clerk_test@example\.com$/);
  await clerkSetup({ publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY });
  const browser = await chromium.launch({ channel: "chrome" });
  const server = createServer();
  const rooms = new Set();
  const users = Array.from({ length: count }, (_, i) => {
    const id = randomUUID();
    const tag = (i || count > 2 ? "long_handle_" : "racer_") + id.slice(0, 8);
    return { id, tag, clerkUserId: "user_" + id, displayName: tag };
  });
  const [a, b] = users;
  const ids = { in: users.map(user => user.id) };
  const live = new Live(async () => {});
  const sockets = attachSockets(server, live, async token => {
    const user = users.find(player => player.id === token);
    return user && { user: user.clerkUserId, session: user.id, expires: Date.now() + 60000 };
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await browser.close();
    sockets.clients.forEach(ws => ws.terminate());
    await new Promise(resolve => sockets.close(resolve));
    server.close();
    await live.rooms.stop();
    await live.inbox.refresh();
    await prisma.$transaction(async tx => {
      const rows = await tx.gameInvite.findMany({ where: { senderId: ids } });
      await tx.gameInvite.deleteMany({ where: { senderId: ids } });
      await tx.gameResult.deleteMany({ where: { userId: ids } });
      await tx.game.deleteMany({ where: { id: { in: rows.flatMap(row => row.acceptedGameId ?? []) } } });
      await tx.roomMember.deleteMany({ where: { userId: ids } });
      await tx.game.deleteMany({ where: { roomId: { in: [...rooms] } } });
      await tx.room.deleteMany({ where: { id: { in: [...rooms] } } });
      await tx.friendship.deleteMany({ where: { lowUserId: ids } });
      await tx.user.deleteMany({ where: { id: ids } });
    });
    await prisma.$disconnect();
  });
  await prisma.user.createMany({ data: users });
  await changeFriendship(a.id, b.id, "request");
  await changeFriendship(b.id, a.id, "accept");

  const login = await browser.newPage();
  await setupClerkTestingToken({ page: login });
  let verified = false;
  login.on("websocket", ws => {
    if (ws.url().endsWith("/duel")) ws.on("framereceived", ({ payload }) => {
      if (JSON.parse(payload).type === "hello") verified = true;
    });
  });
  await login.goto(home + (count > 2 ? "rooms#join=ABCDefgh1234_567" : "duel"));
  await login.waitForURL("**/sign-in**");
  await login.goto(home);
  await clerk.loaded({ page: login });
  await clerk.signIn({ page: login, emailAddress });
  if (count > 2) {
    await login.goto(home + "onboarding");
    await login.waitForURL(home + "rooms");
    await expect(login.getByLabel("Room code or link")).toHaveValue("ABCDefgh1234_567");
    await button(login, "Cancel").click();
  } else await login.goto(home);
  await expect.poll(() => verified, { timeout: 15000 }).toBe(true);
  const storageState = await login.context().storageState();
  await login.close();

  async function player(me, other, mobile) {
    const page = await browser.newPage({ storageState, hasTouch: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      reducedMotion: mobile ? "reduce" : "no-preference" });
    page.setDefaultTimeout(15000);
    await setupClerkTestingToken({ page });
    const friends = Array.from({ length: 20 }, (_, i) => {
      const tag = i ? "practice_" + i : other.tag;
      return { tag, displayName: tag, avatarRef: null };
    });
    await page.route("**/api/friends", route => route.fulfill({
      json: { friends, incoming: [], outgoing: [], blocked: [] },
    }));
    await page.route("**/api/solo", route => route.fulfill({ json: { ok: true } }));
    await page.routeWebSocket("**/duel", socket => {
      const ws = new WebSocket("ws://127.0.0.1:" + server.address().port + "/duel", {
        origin: "http://localhost:3000",
      });
      const opened = once(ws, "open");
      socket.onMessage(async raw => {
        const message = JSON.parse(raw);
        if (message.type === "auth") message.token = me.id;
        await opened;
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
      });
      ws.on("message", data => {
        const frame = JSON.parse(data.toString());
        if (frame.type === "room" && frame.room) rooms.add(frame.room.id);
        socket.send(data.toString());
      });
      ws.on("close", () => socket.close());
      socket.onClose(() => ws.close());
    });
    await page.goto(home);
    await page.getByRole("button", { name: /^@/ }).waitFor();
    return page;
  }
  return { users, player };
}
