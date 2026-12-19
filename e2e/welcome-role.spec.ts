import { test, expect } from "./helpers/test";
import type { Page } from "@playwright/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * GEN-2612-004 (Hitesh QA 13-14 Dec 2026) - a sign-up from plain /register
 * (no ?role=) has intendedRole null, and the welcome sequence used to end on
 * "Start browsing events" without ever asking whether the person performs,
 * organises or runs a venue. The last card now asks "What brings you here?"
 * when intendedRole is null; a partner pick turns the CTA into
 * "Apply as <role>" -> /profile?role=<role> and saves intendedRole.
 *
 * Like welcome-brand.spec.ts, this never touches a persona's saved state
 * (T6): it rewrites only this page's /api/auth/session response
 * (onboardedAt null, chosen intendedRole, no phone step) and answers the
 * finishing PATCH /api/users/me itself, so nothing is written. Runs at 390
 * (mobile-chrome) and 1440 (chromium-desktop).
 *
 * Regression shape: on origin/qa the card has no welcome-role-question, so
 * the first test fails; on the branch it passes.
 */
test.use({ storageState: authFile("atul") });

async function fakeOnboardingSession(page: Page, intendedRole: string | null) {
  await page.route("**/api/auth/session", async (route) => {
    const res = await route.fetch();
    const body = await res.json().catch(() => null);
    if (body?.user) {
      body.user.onboardedAt = null;
      body.user.needsPhoneVerification = false;
      body.user.intendedRole = intendedRole;
    }
    await route.fulfill({ response: res, json: body });
  });
}

/** Answers PATCH /api/users/me without touching the DB; records the bodies. */
async function stubUsersMePatch(page: Page) {
  const bodies: any[] = [];
  await page.route("**/api/users/me", (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    bodies.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, user: {} }) });
  });
  return bodies;
}

async function goToAllSet(page: Page) {
  await page.goto("/events");
  await expect(page.getByTestId("welcome-step1-heading")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Get started" }).click();
  // The notifications step skips itself when push is unsupported or already
  // decided; press its "Not now" only when its "Enable" button is showing
  // (the All-set card has its own "Not now", which must not be pressed).
  const allSet = page.getByRole("heading", { name: "You're all set" });
  const enable = page.getByRole("button", { name: "Enable", exact: true });
  await expect(allSet.or(enable)).toBeVisible();
  if (await enable.isVisible()) await page.getByRole("button", { name: "Not now" }).click();
  await expect(allSet).toBeVisible();
}

test("[GEN-2612-004] plain sign-up is asked its role; 'I run a venue' leads to the venue application", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await fakeOnboardingSession(page, null);
  const patches = await stubUsersMePatch(page);
  await goToAllSet(page);

  const question = page.getByTestId("welcome-role-question");
  await expect(question).toBeVisible();
  await expect(question).toContainText("What brings you here?");
  const options = question.getByRole("radio");
  await expect(options).toHaveCount(4);
  await expect(options).toHaveText(["Find and book shows", "I perform", "I organise shows", "I run a venue"]);
  // Default: nothing picked, CTA unchanged.
  for (const opt of await options.all()) await expect(opt).toHaveAttribute("aria-checked", "false");
  const cta = page.getByTestId("welcome-final-cta");
  await expect(cta).toHaveText("Start browsing events");
  // 44px minimum tap targets.
  for (const opt of await options.all()) {
    const box = await opt.boundingBox();
    expect(box!.height, "option tap target").toBeGreaterThanOrEqual(44);
  }

  // Audience keeps browsing.
  await page.getByTestId("welcome-role-audience").click();
  await expect(page.getByTestId("welcome-role-audience")).toHaveAttribute("aria-checked", "true");
  await expect(cta).toHaveText("Start browsing events");

  // Venue: one tap selects it (and only it) and changes the CTA.
  await page.getByTestId("welcome-role-venue").click();
  await expect(page.getByTestId("welcome-role-venue")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("welcome-role-audience")).toHaveAttribute("aria-checked", "false");
  await expect(cta).toHaveText("Apply as Venue Owner");
  await page.screenshot({ path: `test-results/gen-2612-004-welcome-role-venue-${vp}.png` });

  await cta.click();
  await expect(page).toHaveURL(/\/profile\/?\?role=venue$/, { timeout: 20_000 });
  expect(patches[0]).toEqual({ onboardingComplete: true, intendedRole: "venue" });
});

test("[GEN-2612-004] a ?role=artist sign-up is not asked again", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await fakeOnboardingSession(page, "artist");
  await goToAllSet(page);
  await expect(page.getByTestId("welcome-role-question")).toHaveCount(0);
  await expect(page.getByTestId("welcome-final-cta")).toHaveText("Apply as Artist");
  await page.screenshot({ path: `test-results/gen-2612-004-welcome-role-artist-${vp}.png` });
});

test("[GEN-2612-004] /profile Organiser Apply with no organisation name: error sits under the field", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  // Applications open (W2), whatever QA's switch says; any apply POST is
  // counted and refused so nothing is created.
  await page.route("**/api/platform-settings/launch-waves**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ W1: true, W2: true, W3: true, W4: true }) })
  );
  const posts = { n: 0 };
  await page.route("**/api/organisers/apply**", (route) => {
    posts.n++;
    return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
  });
  await page.goto("/profile/");
  const card = page.locator("#apply-organiser");
  const field = card.getByTestId("org-name-input");
  await expect(field).toBeVisible({ timeout: 20_000 });
  await expect(field).toHaveValue("");
  const apply = card.getByRole("button", { name: "Apply", exact: true });
  await apply.scrollIntoViewIfNeeded();
  await apply.click();

  const error = card.getByTestId("org-name-error");
  await expect(error).toBeVisible();
  await expect(error).toHaveText("Enter an organisation or brand name first.");
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toBeInViewport();
  // Right under the field, not a banner at the top of the page.
  const gap = await page.evaluate(() => {
    const f = document.querySelector('[data-testid="org-name-input"]')!.getBoundingClientRect();
    const e = document.querySelector('[data-testid="org-name-error"]')!.getBoundingClientRect();
    return e.top - f.bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(16);
  await expect(page.getByText("Enter an organisation or brand name first.")).toHaveCount(1);
  expect(posts.n).toBe(0);
  await page.screenshot({ path: `test-results/gen-2612-004-profile-org-error-${vp}.png` });

  // Typing clears it.
  await field.fill("E2E Org");
  await expect(error).toHaveCount(0);
});
