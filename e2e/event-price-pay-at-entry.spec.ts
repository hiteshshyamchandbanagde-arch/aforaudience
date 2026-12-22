import { test, expect } from "./helpers/test";
import { PAE_SEATS_EVENT_ID } from "./helpers/pay-at-entry-fixture";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-044 + BUG-2612-050 - public event page, pay-at-entry price on a
 * phone. The sticky bar truncated "₹200 · pay Radhe Mausa…"; the price card
 * wrapped the spots count mid-row with a stray "·"; the policy line said
 * "AFA's". Now: headline "₹N · Pay at entry" (sticky bar and card), a small
 * line "Pay {organiser} at the venue (cash/UPI)", spots on their own row
 * under 480 px.
 *
 * On the suite's pay-at-entry fixture event (owned by the fixture
 * organiser, global-setup keeps it upcoming; read-only):
 * 390 - card headline reads "₹250 · Pay at entry" in at most 2 lines, the
 * organiser line names the organiser, the spots row sits below the
 * headline; scrolled past the card, the sticky bar's price is not
 * truncated (scrollWidth <= clientWidth).
 * 1440 - same headline and organiser line; the spots row shares the
 * headline's row (unchanged desktop layout).
 */

test("[BUG-2612-044][BUG-2612-050] pay-at-entry price reads clean", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto(`/events/${PAE_SEATS_EVENT_ID}/`);

  const headline = page.locator("[data-afa-price-headline]");
  await expect(headline).toHaveText("₹250 · Pay at entry");
  await expect(page.locator("[data-afa-pay-organiser-line]")).toHaveText(/^Pay .+ at the venue \(cash\/UPI\)$/);

  const lines = await headline.evaluate((el) => {
    const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2;
    return Math.round(el.getBoundingClientRect().height / lh);
  });
  expect(lines).toBeLessThanOrEqual(2);

  const spots = page.locator("[data-afa-spots-row]");
  const [h, s] = [await headline.boundingBox(), await spots.boundingBox()];
  expect(h && s).toBeTruthy();
  if (isMobile) {
    // Own row: starts below the headline.
    expect(s!.y).toBeGreaterThanOrEqual(h!.y + h!.height - 1);
    // One line, so no "·" lands at a line start.
    const spotLines = await spots.evaluate((el) => new Set(Array.from(el.getClientRects()).map((r) => Math.round(r.top))).size);
    expect(spotLines).toBe(1);

    // Sticky bar: scroll the in-page button off screen, then check the price fits.
    await page.mouse.wheel(0, 4000);
    const sticky = page.locator("[data-afa-sticky-cta]");
    await expect(sticky).toBeVisible();
    const price = sticky.locator("div > div").nth(1);
    await expect(price).toHaveText("₹250 · Pay at entry");
    const truncated = await price.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(truncated).toBe(false);
  } else {
    // Desktop unchanged: spots on the headline's row.
    expect(Math.abs(s!.y - h!.y)).toBeLessThan(h!.height);
  }
});
