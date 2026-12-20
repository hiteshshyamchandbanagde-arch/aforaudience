import { test, expect, gotoDashboard, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2610-025 - venue Bookings, "Past Requests" (Hitesh's phone, 8 Oct):
 * the date sat after the calendar emoji, which Android draws as a calendar
 * reading "July 17" next to "1 Oct 2026"; "Message Organiser" led with the
 * speech-bubble emoji; and the amount read ₹37417 while the cards above
 * read ₹37,417. Now: the app's own calendar and message icons (SVG, same
 * on every phone) and the shared formatINR.
 *
 * As Vinayak. The browser's copy of /api/venues/my-bookings is one fixed
 * synthetic CONFIRMED past booking of ₹37,417 (20 Dec: no longer built from
 * his real one), so the row, its Message Organiser button and its pixels
 * are the same whatever QA's bookings are.
 * Read-only. At 390 and 1440, with a screenshot baseline of the row.
 */

test.use({ storageState: authFile("vinayak") });

/** A CONFIRMED past booking of ₹37,417 on 1 Oct 2026; every field fixed. */
const PAST_BOOKING = {
  id: "e2e-past-icons",
  venueId: "e2e-past-icons-venue",
  organiserId: "e2e-past-icons-organiser",
  eventId: "e2e-past-icons-event",
  status: "CONFIRMED",
  amount: 37417,
  fromDate: "2026-10-01T00:00:00.000Z",
  toDate: "2026-10-01T00:00:00.000Z",
  createdAt: "2026-09-30T17:25:00.943Z",
  paymentMethod: "NONE",
  directPayStatus: null,
  venue: { id: "e2e-past-icons-venue", name: "Koregaon Park Lounge", city: "Pune" },
  organiser: { orgName: "Omkar Live Presents" },
  event: { id: "e2e-past-icons-event", title: "E2E past icons", date: "2026-10-01T00:00:00.000Z" },
};

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{231A}-\u{23FF}]/u;

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  // The spec owns its data (docs/testing-rules.md T8, 20 Dec 2026): one
  // fixed synthetic booking, so the screenshot changes only when the UI
  // does. It used to be copied from Vinayak's latest real booking, and his
  // new bookings on 20 Dec moved the row by 1254 px. The names are the ones
  // the baseline was taken with (Koregaon Park Lounge, Omkar Live Presents).
  await page.route("**/api/venues/my-bookings**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([PAST_BOOKING]) }),
  );
});

test("[BUG-2610-025] Past Requests: calendar and message icons are the app's SVG icons, not emoji, and the amount reads ₹37,417", async ({ page, isMobile }) => {
  await gotoDashboard(page, "/dashboard/venue/bookings");
  await hideFloatingOverlays(page);
  // data-afa-* hooks, not the English text: venue Bookings follows the UI language (GEN-2610-007).
  await expect(page.locator('h2[data-afa-section="past"]')).toHaveText("Past Requests");

  const row = page.getByRole("main").locator("div").filter({ hasText: "E2E past icons" }).filter({ has: page.locator('[data-afa-message-button="VENUE_BOOKING"]') }).last();
  await expect(row).toBeVisible();

  // Money: the shared formatter, the same as the summary cards above.
  await expect(row).toContainText("₹37,417");
  await expect(row).not.toContainText("₹37417");

  // Date line: the calendar icon, then the date; no emoji anywhere in the row.
  const dateLine = row.locator("p").filter({ hasText: "1 Oct 2026" });
  await expect(dateLine.locator('svg[data-afa-icon="calendar"]')).toHaveCount(1);
  const button = row.locator('[data-afa-message-button="VENUE_BOOKING"]');
  await expect(button).toContainText("Message Organiser");
  await expect(button.locator('svg[data-afa-icon="message"]')).toHaveCount(1);
  const text = (await row.innerText()).trim();
  expect(EMOJI.test(text), `no emoji in the row: ${JSON.stringify(text)}`).toBe(false);

  // The icon is centred on its line of text, not sitting on the baseline.
  const [iconBox, lineBox] = await Promise.all([
    dateLine.locator("svg").boundingBox(),
    dateLine.boundingBox(),
  ]);
  expect(iconBox && lineBox).toBeTruthy();
  const iconMid = iconBox!.y + iconBox!.height / 2;
  expect(Math.abs(iconMid - (lineBox!.y + lineBox!.height / 2)), "calendar icon centred on the date line").toBeLessThan(4);

  // At full scroll the page leaves room for the phone tab bar (20 Dec probe:
  // row bottom 624, nav top 774), so a user sees the whole row. The check
  // proves it: scrolled to the bottom, the row ends above the bottom nav.
  if (isMobile) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const nav = page.locator("nav.fixed.bottom-0").first();
    const [rowAtEnd, navBox] = await Promise.all([row.boundingBox(), nav.boundingBox()]);
    expect(rowAtEnd && navBox).toBeTruthy();
    expect(rowAtEnd!.y + rowAtEnd!.height, "last Past Request ends above the tab bar at full scroll").toBeLessThanOrEqual(navBox!.y);
  }
  // Centre the row before the capture: scrollIntoViewIfNeeded stops with it
  // at the viewport bottom, behind the fixed tab bar (#836, 20 Dec).
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect(row).toHaveScreenshot(`past-request-row-${isMobile ? 390 : 1440}.png`, { animations: "disabled" });
});
