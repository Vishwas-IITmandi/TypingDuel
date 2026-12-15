import assert from "node:assert/strict";
import test from "node:test";
import { expect } from "@playwright/test";
import { multiplayer, button, capture, home } from "./multiplayer.mjs";
import { summary } from "../../backend/dist/stats.js";

test("six seats, uninterrupted practice, shared passage and room standings", async t => {
  const { users, player } = await multiplayer(t, 6);
  const [a, b] = users;
  const desktop = await player(a, b, false);
  const mobile = await player(b, a, true);
  await button(desktop, "Rooms").press("Enter");
  await button(desktop, "Create room").press("Enter");
  const code = await desktop.locator("main code").innerText();
  assert.match(code, /^[A-Za-z0-9_-]{16}$/);
  await desktop.getByRole("group", { name: "Test mode" }).getByText("words", { exact: true }).click();
  await desktop.getByRole("group", { name: "Word count" }).getByText("10", { exact: true }).click();
  await desktop.getByText("round 1 · 10 words").waitFor();
  const typing = mobile.getByLabel("Typing test").filter({ visible: true });
  await typing.press("a");
  await button(desktop, "Invite").first().click();
  const toast = mobile.getByRole("complementary", { name: "Room invitation" });
  await toast.waitFor();
  await expect(typing).toBeFocused();
  assert.equal(await toast.evaluate(el => getComputedStyle(el).animationName), "none");
  await button(desktop, "Cancel").first().click();
  await expect(toast).toHaveCount(0);
  await button(desktop, "Invite").first().click();
  await button(mobile, "Accept").click();
  await mobile.waitForURL(home + "rooms");
  const others = [];
  for (const user of users.slice(2)) {
    const page = await player(user, a, false);
    if (!others.length) await page.goto(home + "rooms#join=" + code);
    else {
      await button(page, "Rooms").click();
      await page.getByLabel("Room code or link").fill(others.length === 1 ? home + "rooms#join=" + code : code);
    }
    await expect(button(page, "Join")).toBeEnabled();
    await button(page, "Join").click();
    await button(page, "Ready").click();
    others.push(page);
  }
  await mobile.getByText("players · 6/6").waitFor();
  await button(mobile, "Ready").click();
  await expect(button(desktop, "Start")).toBeEnabled();
  await capture(desktop, "lobby-1440");
  await capture(mobile, "lobby-390");
  await button(desktop, "Start").click();
  const input = mobile.getByLabel("Room typing");
  await mobile.locator("[data-blurred=false]:visible").waitFor();
  const passage = page => page.locator("[data-blurred=false]:visible > span").allTextContents();
  const words = await passage(mobile);
  assert.equal(words.length, 10);
  assert.deepEqual(await passage(desktop), words);
  await input.focus();
  await mobile.keyboard.insertText(words[0][0]);
  await expect(mobile.locator("[data-state=correct]:visible")).toHaveCount(1);
  await capture(desktop, "race-1440");
  await capture(mobile, "race-390");
  await input.pressSequentially(words.join(" ").slice(1), { delay: 15 });
  await mobile.getByText(/Finished in/).waitFor();
  for (const page of others) await button(page, "Leave room").click();
  await desktop.getByText("players · 2/6").waitFor();
  await desktop.getByLabel("Room typing").pressSequentially(words.join(" "), { delay: 15 });
  await expect(desktop.locator("main table tbody tr")).toHaveCount(6, { timeout: 15000 });
  for (const page of [desktop, mobile]) {
    await button(page, "Back to lobby").waitFor();
    await expect(page.getByText("DNF", { exact: true })).toHaveCount(4);
    await capture(page, page === desktop ? "results-1440" : "results-390");
    await button(page, "Back to lobby").click();
    await expect(page.locator("main code")).toHaveText(code);
    await page.getByText("round 2 · 10 words").waitFor();
  }
  await button(desktop, "Leave room").click();
  await mobile.getByText("players · 1/6").waitFor();
  await button(mobile, "Leave room").click();
  await button(mobile, "Create room").waitFor();
  for (const user of users) assert.equal((await summary(user.id, { category: "ROOM" })).plays, 1);
});
