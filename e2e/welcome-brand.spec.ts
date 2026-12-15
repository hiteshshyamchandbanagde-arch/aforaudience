import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";

/**
 * BUG-2612-002 (Hitesh manual QA 13-14 Dec 2026) - the post-signup Welcome
 * sequence had no brand: step 1 "Welcome to AforAudience" rendered the name
 * as plain text and the final "You're all set" card had no logo.
 *
 * The sequence shows while the session's onboardedAt is null. Instead of
 * clearing a persona's saved onboardedAt (T6: never change persona state,
 * and parallel specs share Atul), this spec rewrites only this page's
 * /api/auth/session response so the client sees onboardedAt: null and no
 * phone to verify. Nothing is written: it never presses the final CTA (the
 * only step that PATCHes onboarding).
 *
 * Checks at 390 (mobile-chrome) and 1440 (chromium-desktop), new logo ON
 * (?newlogo=1): the logo mark sits above the step-1 heading, the heading
 * holds the red-A BrandWordmark with "AforAudience" as its text, and the
 * final card shows the mark. Screenshots of both cards go to test-results/.
 *
 * Regression shape: on origin/qa neither card renders a new-logo-mark and
 * the heading has no brand-wordmark, so this fails; on the branch it passes.
 */
test.use({ storageState: authFile("atul") });

test("[BUG-2612-002] welcome cards carry the logo mark and red-A wordmark", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await page.route("**/api/auth/session", async (route) => {
    const res = await route.fetch();
    const body = await res.json().catch(() => null);
    if (body?.user) {
      body.user.onboardedAt = null;
      body.user.needsPhoneVerification = false;
    }
    await route.fulfill({ response: res, json: body });
  });

  await page.goto("/events?newlogo=1");
  const heading = page.getByTestId("welcome-step1-heading");
  await expect(heading).toBeVisible({ timeout: 20_000 });

  const mark = page.locator('[data-testid="new-logo-mark"][data-spot="welcome"]');
  await expect(mark).toBeVisible();
  // Both boxes in ONE frame: the card slides up on mount (afa-sheet-mount,
  // translateY 100% -> 0), so two separate boundingBox() calls measured the
  // mark and the heading at different points of the slide and reported a
  // false ~10px "overlap" (run 49407186865). Measured on the preview at rest
  // and mid-slide, the mark's bottom is always 12px above the heading's top.
  const gap = await page.evaluate(() => {
    const m = document.querySelector('[data-testid="new-logo-mark"][data-spot="welcome"]')!.getBoundingClientRect();
    const h = document.querySelector('[data-testid="welcome-step1-heading"]')!.getBoundingClientRect();
    return h.top - m.bottom;
  });
  expect(gap, "mark above the heading").toBeGreaterThanOrEqual(-1);

  const wordmark = heading.getByTestId("brand-wordmark");
  await expect(wordmark).toHaveText("AforAudience");
  await expect(heading).toHaveText("Welcome to AforAudience");
  const aColor = await wordmark.getByTestId("brand-wordmark-a").evaluate((el) => getComputedStyle(el).color);
  const restColor = await heading.evaluate((el) => getComputedStyle(el).color);
  expect(aColor, "the A is in the brand-mark red, not the heading colour").not.toBe(restColor);
  await page.screenshot({ path: `test-results/bug-2612-002-welcome-step1-${vp}.png` });

  // Get started -> notifications (no phone step) -> You're all set.
  // The notifications step skips itself when push is unsupported or already
  // decided, so press its "Not now" only if it is showing. The step is told
  // apart by its "Enable" button: the All-set card has a "Not now" too (it
  // completes onboarding, so it must never be pressed here), and
  // an or() of the two "Not now"-ish locators hit a strict-mode error.
  await page.getByRole("button", { name: "Get started" }).click();
  const allSet = page.getByRole("heading", { name: "You're all set" });
  const enable = page.getByRole("button", { name: "Enable", exact: true });
  await expect(allSet.or(enable)).toBeVisible();
  if (await enable.isVisible()) await page.getByRole("button", { name: "Not now" }).click();
  await expect(allSet).toBeVisible();
  await expect(page.locator('[data-testid="new-logo-mark"][data-spot="welcome-done"]')).toBeVisible();
  await page.screenshot({ path: `test-results/bug-2612-002-welcome-allset-${vp}.png` });
});
