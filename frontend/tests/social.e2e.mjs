import assert from "node:assert/strict";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { clerk, clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";

// Use the existing development player for authenticated reads. Simulate a second
// player and intercept writes to avoid changing that account's data.
test("Friends, profiles and completed practice", async t => {
  const emailAddress = process.env.CLERK_TEST_EMAIL;
  assert.match(emailAddress ?? "", /\+clerk_test@example\.com$/);
  const home = "http://localhost:3000/";
  await clerkSetup({ publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(15000);
  await setupClerkTestingToken({ page });
  const button = name => page.getByRole("button", { name, exact: true });
  const selectTenWords = async () => {
    await page.getByRole("group", { name: "Test mode" }).getByText("words", { exact: true }).click();
    await page.getByRole("group", { name: "Word count" }).getByText("10", { exact: true }).click();
  };
  const fits = async name => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
    if (process.env.SOCIAL_SCREENSHOTS) {
      await page.screenshot({ path: "coverage/" + name + ".png", fullPage: true });
    }
  };
  const saves = [];
  await page.route("**/api/solo", route => {
    saves.push(route.request().postDataJSON());
    return saves.length === 1 ? route.abort() : route.fulfill({ json: { ok: true } });
  });
  const type = async () => {
    const words = await page.locator("[data-blurred]:visible > span").allTextContents();
    assert.equal(words.length, 10);
    await page.getByLabel("Typing test").pressSequentially(words.join(" "), { delay: 18 });
  };
  await page.goto(home);
  await button("Account").waitFor();
  await selectTenWords();
  await type();
  await expect(page.getByRole("region", { name: "Test results" })).toBeVisible();
  await page.goto(home + "friends");
  await page.waitForURL("**/sign-in**");
  assert.equal(saves.length, 0);
  await page.goto(home);
  await clerk.loaded({ page });
  await clerk.signIn({ page, emailAddress });
  await page.goto(home);
  const account = page.getByRole("button", { name: /^@/ });
  await account.click();
  await page.getByRole("menuitem", { name: "Profile" }).click();
  await page.getByRole("heading", { name: "personal bests" }).waitFor();
  await fits("owner-1440");
  await page.getByRole("link", { name: "friends" }).click();
  const search = page.getByLabel("Find player by username");
  await search.waitFor();
  await fits("friends-1440");

  const tag = "twenty_letters_12345";
  const player = { tag, displayName: tag, avatarRef: null };
  const solo = { plays: 12, completed: 12, averageWpm: 72.5, averageAccuracy: 96.8 };
  const record = { wins: 6, losses: 4, draws: 2 };
  const stats = {
    solo, duel: { ...solo, ...record }, room: { ...solo, wins: 2, dnf: 0 },
    headToHead: { wins: 1, losses: 3, draws: 0 },
    bests: [{ category: "SOLO", mode: "TIME", target: 15, netWpm: 94, accuracy: 98 }],
  };
  let relationship = "none";
  await page.route("**/api/profile/" + tag, route => route.fulfill({
    json: { player, relationship, stats: relationship === "friend" ? stats : null },
  }));
  await page.route("**/api/friends", route => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: {
        friends: relationship === "friend" ? [player] : [], blocked: [],
        incoming: relationship === "incoming" ? [player] : [], outgoing: [],
      } });
    }
    const body = route.request().postDataJSON();
    assert.equal(body.tag, tag);
    relationship = { request: "outgoing", cancel: "none", accept: "friend", block: "blocked",
      unblock: "none", unfriend: "none" }[body.action];
    return route.fulfill({ json: { ok: true } });
  });
  await search.fill("@bad!");
  await search.press("Enter");
  await page.getByRole("search").getByRole("alert").waitFor();
  await search.fill(" @" + tag.toUpperCase() + " ");
  await search.press("Enter");
  await button("Add friend").click();
  await button("Cancel request").click();
  await button("Add friend").waitFor();
  relationship = "incoming";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "friends" }).click();
  await page.getByText("received 1").click();
  await button("Accept").waitFor();
  await fits("friends-390");
  await button("Accept").click();
  await page.getByText("friends 1").click();
  await page.getByRole("link", { name: "@" + tag }).click();
  await page.getByText("94 wpm").waitFor();
  await fits("profile-390");
  await page.getByRole("radio", { name: "duels" }).click();
  await page.getByText(/Your head-to-head · 1 win · 3 losses/).waitFor();
  await page.getByRole("radio", { name: "solo" }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await fits("profile-1440");
  await button("Remove friend").click();
  await page.keyboard.press("Escape");
  await expect(button("Remove friend")).toBeFocused();
  // Hold a stale profile read until the block has already revoked access.
  const delayed = Promise.withResolvers();
  await page.route("**/api/profile/" + tag, route => delayed.resolve(route), { times: 1 });
  await button("Refresh").click();
  const stale = await delayed.promise;
  await button("Block").click();
  await button("Confirm").click();
  await button("Unblock").waitFor();
  await stale.fulfill({ json: { player, relationship: "friend", stats } });
  await expect(page.getByRole("heading", { name: "personal bests" })).toHaveCount(0);
  await button("Unblock").click();
  await button("Add friend").waitFor();

  await button("Back to practice").click();
  await account.waitFor();
  await selectTenWords();
  await page.getByLabel("Typing test").press("a");
  await button("Restart test").click();
  assert.equal(saves.length, 0);
  await type();
  await expect(page.getByRole("region", { name: "Test results" })).toBeVisible();
  await expect(button("Retry save"), "initial save attempts: " + saves.length).toBeVisible();
  await button("Retry save").click();
  await page.getByText(/Result saved/).waitFor();
  await button("retry words").click();
  await type();
  await page.getByText(/Practice retry saved/).waitFor();
  assert.equal(saves.length, 3);
  assert.deepEqual(saves[0], saves[1]);
  assert.notEqual(saves[0].id, saves[2].id);
  assert.equal(saves[0].seed, saves[2].seed);
  assert.equal(saves[0].isRetry, false);
  assert.equal(saves[2].isRetry, true);
  assert.ok(!("typed" in saves[0]));
  await page.getByRole("link", { name: "View profile" }).click();
  await page.getByRole("heading", { name: "personal bests" }).waitFor();
  await account.click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await button("Account").waitFor();
  await page.goto(home + "profile");
  await page.waitForURL("**/sign-in**");
  await expect(page.getByRole("heading", { name: "personal bests" })).toHaveCount(0);
});
