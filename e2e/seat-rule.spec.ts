import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-010 (Hitesh, 14 Dec 2026) - per-person seat rule.
 *
 * Atul (audience) pledged +1 for an artist on a free GA show (a ₹0 comp
 * booking holding { General: 1 } + its PlusOne row). With
 * maxSeatsPerBooking 4 per PERSON:
 *   - the seat page says "You already hold 1 — up to 3 more";
 *   - asking for 4 more is refused with the held/remaining message;
 *   - 3 more join the SAME booking (one ticket, General × 4);
 *   - one more after that is refused.
 *
 * Regression shape: on origin/qa the cap is per booking, so 4 more is
 * accepted as a second booking and the page has no "You already hold" line.
 *
 * Writes data: one event, a performance, Atul's booking and +1 - all deleted
 * in afterEach (T6). Persona state is never touched.
 */
test.use({ storageState: authFile("atul") });

const ARTIST = "qa-demo-artist-full-role"; // HRITHIK_ARTIST_ID (upcoming-fixtures.ts)

async function cleanup(eventId: string) {
  await withQaDb(async (db) => {
    await db.query(`DELETE FROM "PlusOne" WHERE "bookingId" IN (SELECT id FROM "Booking" WHERE "eventId" = $1) OR "performanceId" IN (SELECT id FROM "Performance" WHERE "eventId" = $1)`, [eventId]);
    await db.query(`DELETE FROM "Performance" WHERE "eventId" = $1`, [eventId]);
    await db.query(`DELETE FROM "Booking" WHERE "eventId" = $1`, [eventId]);
    await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
  });
}

test("[BUG-2612-010] +1 counts as my seat: picker allows 3 more, 3 join my ticket (General × 4), a 5th is refused @needs-db", async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  const vp = isMobile ? 390 : 1440;
  const eventId = `e2e-seat-rule-${vp}`;
  const bookingId = `${eventId}-plusone-booking`;
  const performanceId = `${eventId}-performance`;

  await cleanup(eventId);
  try {
    await withQaDb(async (db) => {
      await db.query(
        `INSERT INTO "Event" (id, "organiserId", "venueId", title, description, type, status, date, "startTime", "endTime", "isFree", "totalSeats", "availableSeats", "maxSeatsPerBooking", "updatedAt")
         VALUES ($1, 'e2efixtureorg0001org', 'qa-venue-08', 'E2E Fixture: Seat Rule', 'A free show the seat-rule spec creates and deletes.', 'OPEN_MIC', 'APPROVED',
                 date_trunc('day', now()) + interval '60 days', '19:00', '21:00', true, 50, 50, 4, now())`,
        [eventId]
      );
      await db.query(
        `INSERT INTO "Booking" (id, "userId", "eventId", seats, "totalAmount", "subtotalAmount", status)
         SELECT $1, u.id, $2, '{"General": 1}', 0, 0, 'CONFIRMED' FROM "User" u WHERE u.email = 'atul.audience@aforaudience.qa'`,
        [bookingId, eventId]
      );
      await db.query(
        `INSERT INTO "Performance" (id, "eventId", "artistId", slot, duration) VALUES ($1, $2, $3, 1, 10)`,
        [performanceId, eventId, ARTIST]
      );
      await db.query(
        `INSERT INTO "PlusOne" (id, "userId", "performanceId", "bookingId")
         SELECT $1, u.id, $2, $3 FROM "User" u WHERE u.email = 'atul.audience@aforaudience.qa'`,
        [`${performanceId}-plusone`, performanceId, bookingId]
      );
    });

    // Seat picker: "You already hold 1 — up to 3 more".
    await useRuleViewport(page, isMobile);
    await page.goto(`/events/${eventId}/seats/`);
    const holds = page.locator('[data-testid="seats-you-hold"]').filter({ visible: true }).first();
    await expect(holds).toBeVisible({ timeout: 20_000 });
    await expect(holds).toHaveText("You already hold 1 — up to 3 more");
    await page.screenshot({ path: `test-results/seat-rule-picker-${vp}.png`, fullPage: false });

    // 4 more would make 5: refused with the clear message.
    const four = await page.request.post("/api/bookings", { data: { eventId, seats: { General: 4 } } });
    expect(four.status()).toBe(400);
    expect((await four.json()).error).toBe("You already hold 1 seat for this show — you can add up to 3 more.");

    // 3 more: added to the same booking (one ticket, General × 4).
    const three = await page.request.post("/api/bookings", { data: { eventId, seats: { General: 3 } } });
    expect(three.status(), await three.text()).toBe(201);
    const body = await three.json();
    expect(body.merged).toBe(true);
    expect(body.booking.id).toBe(bookingId);
    expect(body.booking.seats).toEqual({ General: 4 });

    // At the cap: one more is refused.
    const fifth = await page.request.post("/api/bookings", { data: { eventId, seats: { General: 1 } } });
    expect(fifth.status()).toBe(400);
    expect((await fifth.json()).error).toBe("You already hold 4 seats for this show — you can add up to 0 more.");

    const rows = await withQaDb(async (db) => {
      const { rows } = await db.query<{ id: string; seats: Record<string, number> }>(
        `SELECT id, seats FROM "Booking" WHERE "eventId" = $1 AND status = 'CONFIRMED'`,
        [eventId]
      );
      return rows;
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].seats).toEqual({ General: 4 });

    // Seat page after the add: 4 held, 46 of 50 left, nothing more to add.
    await page.goto(`/events/${eventId}/seats/`);
    await expect(page.locator('[data-testid="seats-you-hold"]').filter({ visible: true }).first()).toHaveText("You already hold 4 — up to 0 more", { timeout: 20_000 });
    await expect(page.getByText(/46 of 50 seats total/).filter({ visible: true }).first()).toBeVisible();
  } finally {
    await cleanup(eventId);
  }
});
