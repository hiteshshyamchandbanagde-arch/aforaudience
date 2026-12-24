import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * 24 Dec 2026 - profile Apply asked a VERIFIED user for a phone when tapped
 * before GET /api/users/me had answered: the check read the initial
 * "no phone" state (launch-waves-states.spec.ts:102 tapped right after load
 * and met the phone step). Now the tap waits for the load, then goes on;
 * if the load fails the server decides (403 PHONE_REQUIRED -> phone step).
 *
 * Owns its data (T8): /api/users/me is delayed and answers a verified phone,
 * the role status and launch-wave hint are stubbed, and every apply POST is
 * answered here, so nothing is written to QA and atul's real phone/roles
 * do not matter. Runs at 390 and 1440.
 */
test.use({ storageState: authFile("atul") });

const ME_DELAY_MS = 2500;
const VERIFIED = { phone: "+917000000699", isVerified: true };

async function stubPage(page: Page, me: "verified-late" | "fails-late") {
  await page.route("**/api/platform-settings/launch-waves**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ W1: true, W2: true, W3: true, W4: true }) })
  );
  for (const kind of ["organisers", "venue-owners"]) {
    await page.route(`**/api/${kind}/status**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ hasProfile: false, isApproved: false, isActive: false }) })
    );
  }
  await page.route("**/api/users/me", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((r) => setTimeout(r, ME_DELAY_MS));
    if (me === "fails-late") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "boom" }) });
    // A made-up verified user (the page reads only these fields here).
    return route.fulfill({ status: 200, json: { user: { displayName: "Race Test", displayCurrency: "INR", avatar: null, bio: null, ...VERIFIED } } });
  });
}

/** Answers apply POSTs: `ok` = accepted, `phone-required` = the server's 403. Counts them. */
async function stubApply(page: Page, path: string, answer: "ok" | "phone-required") {
  const seen = { posts: 0 };
  await page.route(`**${path}**`, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    seen.posts++;
    if (answer === "phone-required")
      return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ code: "PHONE_REQUIRED", error: "Phone required" }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ message: "Stub: application received" }) });
  });
  return seen;
}

test("[24 Dec] verified user taps venue Apply before /api/users/me loads: no phone step, the application goes on", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await stubPage(page, "verified-late");
  const seen = await stubApply(page, "/api/venue-owners/apply", "ok");
  await page.goto("/profile/");
  const apply = page.locator("#apply-venue").getByRole("button");
  await apply.scrollIntoViewIfNeeded();
  await apply.click();
  // The apply POST goes out once the load says "verified" (the old code showed
  // the phone step and never sent it). After it, the page refreshes the
  // session, so the stubbed success line is not a stable thing to wait for.
  await expect.poll(() => seen.posts, { timeout: ME_DELAY_MS + 15_000 }).toBe(1);
  await expect(page.getByTestId("partner-phone-step-venue")).toHaveCount(0);
});

test("[24 Dec] verified user taps organiser Apply before /api/users/me loads: no phone step, the application goes on", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await stubPage(page, "verified-late");
  const seen = await stubApply(page, "/api/organisers/apply", "ok");
  await page.goto("/profile/");
  const card = page.locator("#apply-organiser");
  await card.getByRole("textbox").first().fill("Race Test Productions");
  const apply = card.getByRole("button");
  await apply.scrollIntoViewIfNeeded();
  await apply.click();
  // The apply POST goes out once the load says "verified" (the old code showed
  // the phone step and never sent it). After it, the page refreshes the
  // session, so the stubbed success line is not a stable thing to wait for.
  await expect.poll(() => seen.posts, { timeout: ME_DELAY_MS + 15_000 }).toBe(1);
  await expect(page.getByTestId("partner-phone-step-organiser")).toHaveCount(0);
});

test("[24 Dec] /api/users/me fails: Apply lets the server decide and its refusal opens the phone step", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await stubPage(page, "fails-late");
  const seen = await stubApply(page, "/api/venue-owners/apply", "phone-required");
  await page.goto("/profile/");
  const apply = page.locator("#apply-venue").getByRole("button");
  await apply.scrollIntoViewIfNeeded();
  await apply.click();
  await expect(page.getByTestId("partner-phone-step-venue")).toBeVisible({ timeout: ME_DELAY_MS + 15_000 });
  expect(seen.posts).toBe(1);
});
