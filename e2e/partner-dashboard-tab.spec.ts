import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-033 - partners lost the Dashboard tab: on /profile (and the other
 * primary-bar pages) the phone bar was Discover · Messages · Tickets · Saved
 * · Profile for everyone, so an organiser had no way back to the dashboard.
 * Decided (Hitesh 21 Dec, max 5 tabs): partners get Dashboard in Saved's
 * slot and Saved moves to a link inside Profile; Audience is unchanged.
 *
 * 390: Omkar (organiser) on /profile sees Discover · Messages · Tickets ·
 * Dashboard · Profile, Dashboard goes to his dashboard home, and Profile's
 * quick links have Saved. Atul (audience) still sees Saved in the bar and no
 * Saved quick link. 1440: the phone bar stays hidden; the organiser's
 * Saved quick link still shows (FIX-1: partners' only Saved link).
 * Read-only.
 */

const ids = (page: import("@playwright/test").Page) =>
  page.locator("nav[data-afa-tab-bar] a[data-afa-tab]").evaluateAll((els) => els.map((el) => el.getAttribute("data-afa-tab")));

test.describe("organiser (Omkar)", () => {
  test.use({ storageState: authFile("omkar") });

  test("[BUG-2612-033] organiser on /profile has a Dashboard tab; Saved is inside Profile", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await page.goto("/profile/");
    const bar = page.locator('nav[data-afa-tab-bar="primary"]');
    // FIX-1: next.config has trailingSlash: true, so <Link href="/saved">
    // renders href="/saved/" (Next adds the slash; footer-legal/legal-pages
    // match "/terms/" the same way). The old exact "/saved" never matched.
    // Scoped to Profile's quick links; visible at 390 and 1440.
    await expect(page.locator('[data-afa-quick-links] a[href="/saved/"]')).toBeVisible();
    if (!isMobile) {
      await expect(bar).toBeHidden();
      return;
    }
    await expect(bar).toBeVisible();
    expect(await ids(page)).toEqual(["discover", "messages", "tickets", "dashboard", "profile"]);
    await expect(bar.locator('a[data-afa-tab="dashboard"]')).toHaveAttribute("href", /^\/dashboard\/(organiser|venue)/);
  });
});

test.describe("audience (Atul)", () => {
  test.use({ storageState: authFile("atul") });

  test("[BUG-2612-033] audience bar unchanged: Saved stays in the bar", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await page.goto("/profile/");
    const bar = page.locator('nav[data-afa-tab-bar="primary"]');
    // No Saved quick link for audience (Saved stays in their bar).
    await expect(page.locator("[data-afa-quick-links]")).toBeAttached();
    await expect(page.locator('[data-afa-quick-links] a[href="/saved/"]')).toHaveCount(0);
    if (!isMobile) {
      await expect(bar).toBeHidden();
      return;
    }
    await expect(bar).toBeVisible();
    expect(await ids(page)).toEqual(["discover", "messages", "tickets", "saved", "profile"]);
  });
});
