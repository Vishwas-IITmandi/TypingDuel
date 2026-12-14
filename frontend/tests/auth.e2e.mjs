import assert from "node:assert/strict";
import test from "node:test";
import { chromium, expect } from "@playwright/test";
import { clerk, clerkSetup, setupClerkTestingToken } from "@clerk/testing/playwright";

// Run against both local servers with an already onboarded development test user.
// No account is created or changed by this suite.
test("Clerk, practice and player onboarding", async t => {
  const emailAddress = process.env.CLERK_TEST_EMAIL;
  assert.match(emailAddress ?? "", /\+clerk_test@example\.com$/, "Set CLERK_TEST_EMAIL to a development test address");
  const home = "http://localhost:3000/";
  await clerkSetup({ publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(15000);
  await setupClerkTestingToken({ page });
  const button = name => page.getByRole("button", { name, exact: true });
  const action = name => page.getByRole("menuitem", { name });
  const fits = async () => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth));

  await page.goto(home);
  await button("Account").waitFor();
  await fits();
  await page.getByLabel("Typing test").press("a");
  await expect(page.locator("[data-focused=true]").first()).toBeVisible();
  await page.goto(home + "onboarding");
  await page.waitForURL("**/sign-in**");
  await page.getByLabel("Email address", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await fits();
  await page.goto(home);
  await clerk.loaded({ page });
  await clerk.signIn({ page, emailAddress });

  // The real authenticated lookup must skip setup for this player, including on reload.
  await page.goto(home + "onboarding");
  await page.waitForURL(home);
  const account = page.getByRole("button", { name: /^@/ });
  await account.waitFor();
  const tag = await account.getAttribute("aria-label");
  await page.reload();
  await button(tag).waitFor();
  await button(tag).press("ArrowDown");
  await action("Sign out").waitFor();
  await fits();
  await page.keyboard.press("Escape");
  await expect(button(tag)).toBeFocused();

  await page.route("**/api/me", route => route.abort(), { times: 1 });
  await page.reload();
  await button("Account unavailable").click();
  await action("Retry").click();
  await button(tag).waitFor();

  // Simulate an incomplete account and a lost claim race without writing a player.
  await page.route("**/api/me", route => route.fulfill({ json: { player: null } }));
  await page.route("**/api/onboarding", route =>
    route.fulfill({ status: 409, json: { error: "username_taken" } }));
  await page.reload();
  await button("Account").click();
  await action("Finish setup").click();
  const input = page.getByLabel("Username", { exact: true });
  await input.fill("@@invalid");
  await input.press("Enter");
  await page.getByText(/Check the length/).waitFor();
  await input.fill("@Twenty_Letters_12345");
  await expect(page.locator("#feedback")).toHaveText("@twenty_letters_12345");
  await input.press("Enter");
  await page.getByText(/is taken/).waitFor();
  await expect(input).toHaveValue("Twenty_Letters_12345");
  await fits();
  await button("Sign out").click();
  await page.waitForURL(home);
  await button("Account").click();
  await action("Sign in").waitFor();
  await expect(account).toHaveCount(0);
});
