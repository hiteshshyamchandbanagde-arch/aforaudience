import { test, expect } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";
import { PAE_SEATS_EVENT_ID } from "./helpers/pay-at-entry-fixture";

/**
 * BUG-2609-076 part 4 - the event page showed two orange primary buttons
 * at once on a phone: the in-page price card's CTA and the sticky bottom
 * bar's. The bar now hides while the in-page button is on screen and comes
 * back once it scrolls out (IntersectionObserver). Signed out, read-only,
 * on the suite's pay-at-entry fixture (its CTA reads "Reserve"; an online
 * event's reads "Select tickets", same component). At 1440 the bar is
 * phone-only and stays hidden.
 *
 * GEN-2609-009 - the seat page never says "Supports the artist ecosystem"
 * (the full per-locale wording is covered by scripts/fee-wording.test.ts;
 * pay-at-entry draws no fee line, and online-paid seat pages are closed on
 * QA while Paid bookings is off).
 */
test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test("[BUG-2609-076] sticky CTA bar hides while the in-page button is visible", async ({ page, isMobile }) => {
  await page.goto(`/events/${PAE_SEATS_EVENT_ID}/`);
  const hero = page.locator("[data-afa-hero-cta]");
  const sticky = page.locator("[data-afa-sticky-cta]");
  await expect(hero).toBeVisible({ timeout: 20_000 });

  await hero.scrollIntoViewIfNeeded();
  await expect(hero).toBeInViewport();
  await expect(sticky).toBeHidden();
  await expect(sticky).toHaveAttribute("data-afa-sticky-cta-hidden", "");

  if (isMobile) {
    // Scroll the in-page button fully off screen. At 390 it sits low on a
    // short page (top ~1195 of 1926 px, 844 px viewport), so scrolling to
    // the bottom still leaves it in view: take it out past the top when the
    // page is long enough, else out past the bottom (back at the top).
    const offScreenY = await hero.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = r.top + window.scrollY;
      const bottom = r.bottom + window.scrollY;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      if (bottom + 1 <= maxY) return Math.ceil(bottom + 1);
      if (top - 1 >= window.innerHeight) return 0;
      return null;
    });
    expect(offScreenY, "some scroll position puts the in-page button off screen").not.toBeNull();
    await page.evaluate((y) => window.scrollTo(0, y), offScreenY!);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(offScreenY);
    // Out of view: the bar is back, with its own working CTA.
    await expect(hero).not.toBeInViewport();
    await expect(sticky).toBeVisible();
    await expect(sticky.locator("a.afa-book-btn")).toHaveAttribute("href", /\/events\/[^/]+\/seats\/?$/);
  } else {
    // 1440: the booking card may stay pinned in view; the bar never shows.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(sticky).toBeHidden();
  }
});

test("[GEN-2609-009] seat page has no 'Supports the artist ecosystem' line", async ({ page }) => {
  await page.goto(`/events/${PAE_SEATS_EVENT_ID}/seats/`);
  await expect(page.getByText("0 seats", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Supports the artist ecosystem/i)).toHaveCount(0);
});
