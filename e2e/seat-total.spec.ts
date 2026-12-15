import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";
import { withQaDb } from "./helpers/qa-db";
import { PAE_SEATS_EVENT_ID } from "./helpers/pay-at-entry-fixture";

/**
 * Seat page price summary with no seats chosen (4 Oct visual check,
 * dispatch C item 6): a paid event said "0 seats ... Free". It now shows
 * no amount ("—") until a seat is chosen; "Free" stays for free events
 * only. At 390 and 1440, signed out, nothing chosen or written.
 */

// Paid (₹250, pay at entry), numbered seats: helpers/pay-at-entry-fixture.ts.
// Paid bookings is OFF on QA, so the online-paid Jaipur seat page redirects away.
const PAID_EVENT = PAE_SEATS_EVENT_ID;

/** The summary row under the seat choice: "<n> seats" and its amount. */
function summaryRow(page: Page) {
  return page
    .locator("div")
    .filter({ has: page.locator("> span", { hasText: /^0 seats$/ }) })
    .filter({ visible: true })
    .last();
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test("seat page (dispatch C item 6): paid event, no seats chosen: the total shows '—', not 'Free'", async ({ page }) => {
  await page.goto(`/events/${PAID_EVENT}/seats/`);
  const row = summaryRow(page);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row.locator("> span").last()).toHaveText("—");
  await expect(row.getByText("Free", { exact: true })).toHaveCount(0);
});

/**
 * The free event is this spec's own row, dated 60 days from now, so it
 * never ages out. The spec used to pick "any upcoming free event" from
 * /api/events; the seed's last one (qa-general-event-05) went past on
 * 25 Oct and the nightly went red. Owned by the e2e fixture organiser, at a
 * general-admission QA venue; deleted before (a crashed run) and after (T6).
 */
const FREE_EVENT = "e2e-seat-total-free-event";

// BUG-2612-009 occupancy rows (bookings, a performance and its +1): PlusOne
// does not cascade, so children go first, then the event.
const OCC_BOOKING = "e2e-seat-total-occ-booking";
const OCC_PLUS_ONE_BOOKING = "e2e-seat-total-occ-plusone-booking";
const OCC_PERFORMANCE = "e2e-seat-total-occ-performance";
const OCC_USER = "e2efixtureorguser01"; // the fixture organiser's user (pay-at-entry-fixture.ts)
const OCC_ARTIST = "qa-demo-artist-full-role"; // HRITHIK_ARTIST_ID (upcoming-fixtures.ts)

async function removeFreeEvent() {
  await withQaDb(async (db) => {
    await db.query(`DELETE FROM "PlusOne" WHERE "performanceId" = $1 OR "bookingId" IN (SELECT id FROM "Booking" WHERE "eventId" = $2)`, [OCC_PERFORMANCE, FREE_EVENT]);
    await db.query(`DELETE FROM "Performance" WHERE "eventId" = $1`, [FREE_EVENT]);
    await db.query(`DELETE FROM "Booking" WHERE "eventId" = $1`, [FREE_EVENT]);
    await db.query(`DELETE FROM "Event" WHERE id = $1`, [FREE_EVENT]);
  });
}

test.describe("free event", () => {
  test.beforeEach(async () => {
    await removeFreeEvent();
    await withQaDb(async (db) => {
      const { rows } = await db.query<{ seatingMode: string }>(`SELECT "seatingMode" FROM "Venue" WHERE id = 'qa-venue-08'`);
      expect(rows[0]?.seatingMode, "qa-venue-08 is general admission").toBe("GENERAL_ADMISSION");
      await db.query(
        `INSERT INTO "Event" (id, "organiserId", "venueId", title, description, type, status, date, "startTime", "endTime", "isFree", "totalSeats", "availableSeats", "updatedAt")
         VALUES ($1, 'e2efixtureorg0001org', 'qa-venue-08', 'E2E Fixture: Free Seat Total', 'A free show the seat-total spec creates and deletes.', 'OPEN_MIC', 'APPROVED',
                 date_trunc('day', now()) + interval '60 days', '19:00', '21:00', true, 50, 50, now())`,
        [FREE_EVENT]
      );
    });
  });

  test.afterEach(async () => {
    await removeFreeEvent();
  });

  test("seat page (dispatch C item 6): free event, no seats chosen: the total still says 'Free' @needs-db", async ({ page }) => {
    await page.goto(`/events/${FREE_EVENT}/seats/`);
    const row = summaryRow(page);
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row.locator("> span").last()).toHaveText("Free");
  });

  // BUG-2612-009 - GA seats left is live: a 4-seat booking plus a ₹0 +1 comp
  // booking stored the old way (`seats {}` + a PlusOne row) hold 5 of 50.
  // Before the fix the page read Event.availableSeats and said 50.
  test("seat page (BUG-2612-009): 4 booked + one +1 on 50 seats shows 45 left @needs-db", async ({ page }) => {
    await withQaDb(async (db) => {
      await db.query(
        `INSERT INTO "Booking" (id, "userId", "eventId", seats, "totalAmount", "subtotalAmount", status)
         VALUES ($1, $3, $4, '{"General": 4}', 0, 0, 'CONFIRMED'), ($2, $3, $4, '{}', 0, 0, 'CONFIRMED')`,
        [OCC_BOOKING, OCC_PLUS_ONE_BOOKING, OCC_USER, FREE_EVENT]
      );
      await db.query(
        `INSERT INTO "Performance" (id, "eventId", "artistId", slot, duration) VALUES ($1, $2, $3, 1, 10)`,
        [OCC_PERFORMANCE, FREE_EVENT, OCC_ARTIST]
      );
      await db.query(
        `INSERT INTO "PlusOne" (id, "userId", "performanceId", "bookingId") VALUES ($1, $2, $3, $4)`,
        [`${OCC_PERFORMANCE}-plusone`, OCC_USER, OCC_PERFORMANCE, OCC_PLUS_ONE_BOOKING]
      );
    });
    await page.goto(`/events/${FREE_EVENT}/seats/`);
    await expect(page.getByText(/45 of 50 seats total/).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/50 of 50 seats total/).filter({ visible: true })).toHaveCount(0);
  });
});
