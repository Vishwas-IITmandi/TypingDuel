import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { clerk, clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";
import { prisma } from "../../backend/dist/db.js";
import { Live } from "../../backend/dist/duel/live.js";
import { attachSockets } from "../../backend/dist/duel/socket.js";
import { changeFriendship } from "../../backend/dist/social.js";
import { headToHead, summary } from "../../backend/dist/stats.js";

const { WebSocket } = createRequire(new URL("../../backend/package.json", import.meta.url))("ws");
const home = "http://localhost:3000/";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const capture = async (page, name) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
  if (process.env.DUEL_SCREENSHOTS) await page.screenshot({ path: "coverage/duel-" + name + ".png" });
};

// Run with the built backend and both local servers. Verify a real Clerk socket,
// then route each browser's duel traffic to a distinct temporary local player.
// Never forward a Clerk token to the fixture server or write to the test account.
test("desktop and mobile challenge, solo focus, race and consented rematch", async t => {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL).hostname));
  assert.notEqual(process.env.NODE_ENV, "production");
  const emailAddress = process.env.CLERK_TEST_EMAIL;
  assert.match(emailAddress ?? "", /\+clerk_test@example\.com$/);
  await clerkSetup({ publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY });
  const browser = await chromium.launch({ channel: "chrome" });
  const server = createServer();
  const users = [0, 1].map(i => {
    const id = randomUUID();
    const tag = (i ? "long_handle_" : "racer_") + id.slice(0, 8);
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
    await live.inbox.refresh();
    await prisma.$transaction(async tx => {
      const rows = await tx.gameInvite.findMany({ where: { senderId: ids } });
      await tx.gameInvite.deleteMany({ where: { senderId: ids } });
      await tx.gameResult.deleteMany({ where: { userId: ids } });
      await tx.game.deleteMany({ where: { id: { in: rows.flatMap(row => row.acceptedGameId ?? []) } } });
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
  await login.goto(home + "duel");
  await login.waitForURL("**/sign-in**");
  await login.goto(home);
  await clerk.loaded({ page: login });
  await clerk.signIn({ page: login, emailAddress });
  await login.goto(home);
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
      ws.on("message", data => socket.send(data.toString()));
      ws.on("close", () => socket.close());
      socket.onClose(() => ws.close());
    });
    await page.goto(home);
    await page.getByRole("button", { name: /^@/ }).waitFor();
    return page;
  }
  const desktop = await player(a, b, false);
  const mobile = await player(b, a, true);
  for (const page of [desktop, mobile]) {
    await button(page, "Duel").click();
    await button(page, "Challenge").first().waitFor();
    const list = page.getByRole("list", { name: "Friends to challenge" });
    assert.ok(await list.evaluate(el => el.scrollHeight > el.clientHeight));
    await list.focus();
    await list.press("End");
    await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await list.press("Home");
    await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(0);
    await list.blur();
    await capture(page, page === mobile ? "picker-390" : "picker-1440");
  }
  await button(mobile, "test settings").click();
  await capture(mobile, "settings-390");
  await button(mobile, "done").click();
  await button(mobile, "Back to practice").click();
  await mobile.waitForURL(home);
  const typing = mobile.getByLabel("Typing test").filter({ visible: true });
  await typing.click();
  await typing.press("a");
  await expect(typing).toBeFocused();
  await expect(mobile.locator("[data-focused=true]").first()).toBeVisible();
  const challenge = button(desktop, "Challenge").first();
  await desktop.getByRole("group", { name: "Test mode" }).getByText("words", { exact: true }).click();
  await desktop.getByRole("group", { name: "Word count" }).getByText("10", { exact: true }).click();
  await challenge.press("Enter");
  await desktop.getByText("Waiting for @" + b.tag + " to accept").waitFor();
  const toast = mobile.getByRole("complementary", { name: "Duel invitation" });
  await toast.waitFor();
  await expect(typing).toBeFocused();
  assert.equal(await toast.getByRole("button").count(), 2);
  assert.equal(await toast.evaluate(el => getComputedStyle(el).animationName), "none");
  assert.ok((await toast.boundingBox()).y > (await mobile.locator('button[aria-label="Friends"]:visible').boundingBox()).y);
  await capture(mobile, "invite-390");
  await capture(desktop, "waiting-1440");
  const remaining = desktop.locator("main time:visible");
  await expect.poll(async () => parseInt(await remaining.innerText())).toBeLessThan(60);
  const before = parseInt(await remaining.innerText());
  await desktop.reload();
  await remaining.waitFor();
  assert.ok(parseInt(await remaining.innerText()) <= before);
  await desktop.keyboard.press("Escape");
  await expect(toast).toHaveCount(0);
  await desktop.getByRole("group", { name: "Test mode" }).getByText("words", { exact: true }).click();
  await desktop.getByRole("group", { name: "Word count" }).getByText("10", { exact: true }).click();
  await challenge.click();
  await button(mobile, "Reject").click();
  await desktop.getByText("Challenge declined.").waitFor();
  await challenge.click();
  await button(mobile, "Accept").click();
  await button(desktop, "Forfeit").waitFor();
  await button(mobile, "Forfeit").waitFor();
  const passage = page => page.locator("[data-blurred]:visible > span").allTextContents();
  const text = await passage(desktop);
  assert.equal(text.length, 10);
  assert.deepEqual(await passage(mobile), text);
  await mobile.getByLabel("Duel typing").focus();
  await mobile.keyboard.insertText(text[0][0]);
  await expect(mobile.locator("[data-state=correct]")).toHaveCount(1);
  await capture(mobile, "active-390");
  await capture(desktop, "active-1440");
  await desktop.getByLabel("Duel typing").pressSequentially(text.join(" "), { delay: 12 });
  await desktop.getByText(/Finished in/).waitFor();
  await button(mobile, "Forfeit").click();
  await desktop.getByRole("heading", { name: "Victory" }).waitFor();
  await mobile.getByRole("heading", { name: "Defeat" }).waitFor();
  await capture(desktop, "result-1440");
  await capture(mobile, "result-390");
  await button(mobile, "Rematch").click();
  await button(desktop, "Accept").waitFor();
  const rematch = desktop.getByRole("complementary", { name: "Duel invitation" });
  assert.ok(await rematch.evaluate(el => getComputedStyle(el).animationName !== "none"));
  await rematch.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  await capture(mobile, "waiting-390");
  await capture(desktop, "invite-1440");
  await button(desktop, "Accept").click();
  await button(desktop, "Forfeit").waitFor();
  assert.notDeepEqual(await passage(desktop), text);
  await button(desktop, "Forfeit").click();
  await mobile.getByRole("heading", { name: "Victory" }).waitFor();
  await button(mobile, "Back to friends list").click();
  await button(mobile, "Challenge").first().waitFor();
  const games = await prisma.game.findMany({ where: { results: { some: { userId: a.id } } } });
  assert.equal(games.length, 2);
  assert.ok(games.every(game => game.mode === "WORDS" && game.target === 10));
  assert.notEqual(games[0].seed, games[1].seed);
  for (const user of users) assert.equal((await summary(user.id, { category: "DUEL" })).plays, 2);
  assert.deepEqual(await headToHead(a.id, b.id), { wins: 1, losses: 1, draws: 0 });
});
