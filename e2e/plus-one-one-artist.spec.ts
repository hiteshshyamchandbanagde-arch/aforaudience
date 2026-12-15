import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-017 (Hitesh, 15 Dec 2026) - one person can be the +1 of only one
 * artist per show.
 *
 * Atul (audience) holds one confirmed 1-seat booking for a show with two
 * artists, Hrithik (A) and Shahrukh (B), each needing 3 supporters. He taps
 * "I'll be there" for A:
 *   - A's row says he's confirmed; B's button is gone at once (no reload),
 *     replaced by "You're already Hrithik's +1"; same after a reload;
 *   - a direct POST for B is refused with 409 and the rule's message, and
 *     creates no booking and no PlusOne.
 *
 * Regression shape: on origin/qa B's button stays and the POST for B returns
 * 200 with a second PlusOne on the same one-seat booking.
 *
 * Writes data: one event, two performances, Atul's booking and +1 - all
 * deleted in finally (T6). Persona state is never touched.
 */
test.use({ storageState: authFile("atul") });

const ARTIST_A = "qa-demo-artist-full-role"; // Hrithik
const ARTIST_B = "qa-demo-artist-partial-role"; // Shahrukh
const ATUL = "atul.audience@aforaudience.qa";

async function cleanup(eventId: string) {
  await withQaDb(async (db) => {
    await db.query(`DELETE FROM "PlusOne" WHERE "bookingId" IN (SELECT id FROM "Booking" WHERE "eventId" = $1) OR "performanceId" IN (SELECT id FROM "Performance" WHERE "eventId" = $1)`, [eventId]);
    await db.query(`DELETE FROM "Performance" WHERE "eventId" = $1`, [eventId]);
    await db.query(`DELETE FROM "Booking" WHERE "eventId" = $1`, [eventId]);
    await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
  });
}

async function counts(eventId: string) {
  return withQaDb(async (db) => {
    const b = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM "Booking" WHERE "eventId" = $1`, [eventId]);
    const p = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM "PlusOne" WHERE "performanceId" IN (SELECT id FROM "Performance" WHERE "eventId" = $1)`, [eventId]);
    return { bookings: Number(b.rows[0].n), plusOnes: Number(p.rows[0].n) };
  });
}

test("[BUG-2612-017] +1 for artist A: B's button gives way to the quiet line, a direct POST for B is refused @needs-db", async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  const vp = isMobile ? 390 : 1440;
  const eventId = `e2e-plus-one-one-artist-${vp}`;
  const perfA = `${eventId}-perf-a`;
  const perfB = `${eventId}-perf-b`;

  await cleanup(eventId);
  try {
    await withQaDb(async (db) => {
      await db.query(
        `INSERT INTO "Event" (id, "organiserId", "venueId", title, description, type, status, date, "startTime", "endTime", "isFree", "totalSeats", "availableSeats", "maxSeatsPerBooking", "plusOnesRequired", "updatedAt")
         VALUES ($1, 'e2efixtureorg0001org', 'qa-venue-08', 'E2E Fixture: One +1 Per Show', 'A free show the plus-one-one-artist spec creates and deletes.', 'OPEN_MIC', 'APPROVED',
                 date_trunc('day', now()) + interval '60 days', '19:00', '21:00', true, 50, 50, 4, 3, now())`,
        [eventId]
      );
      await db.query(
        `INSERT INTO "Booking" (id, "userId", "eventId", seats, "totalAmount", "subtotalAmount", status)
         SELECT $1, u.id, $2, '{"General": 1}', 0, 0, 'CONFIRMED' FROM "User" u WHERE u.email = $3`,
        [`${eventId}-booking`, eventId, ATUL]
      );
      await db.query(`INSERT INTO "Performance" (id, "eventId", "artistId", slot, duration) VALUES ($1, $2, $3, 1, 10), ($4, $2, $5, 2, 10)`, [perfA, eventId, ARTIST_A, perfB, ARTIST_B]);
    });

    await useRuleViewport(page, isMobile);
    await page.goto(`/events/${eventId}/`);
    const rowA = page.locator(".afa-event-lineup-row").filter({ hasText: "Hrithik", visible: true }).first();
    const rowB = page.locator(".afa-event-lineup-row").filter({ hasText: "Shahrukh", visible: true }).first();
    await expect(rowA.getByRole("button", { name: /I.ll be there for/ })).toBeVisible({ timeout: 20_000 });
    await expect(rowB.getByRole("button", { name: /I.ll be there for/ })).toBeVisible();

    // Confirm A: B updates without a reload.
    await rowA.getByRole("button", { name: /I.ll be there for/ }).click();
    await expect(rowA.getByText("You're confirmed as Hrithik's +1")).toBeVisible({ timeout: 20_000 });
    await expect(rowB.getByText("You're already Hrithik's +1", { exact: true })).toBeVisible();
    await expect(rowB.getByRole("button", { name: /I.ll be there for/ })).toHaveCount(0);
    await page.screenshot({ path: `test-results/plus-one-one-artist-${vp}.png`, fullPage: false });

    // Same after a reload (from GET status).
    await page.reload();
    await expect(rowB.getByText("You're already Hrithik's +1", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(rowB.getByRole("button", { name: /I.ll be there for/ })).toHaveCount(0);
    await expect(rowA.getByRole("button", { name: /I.ll be there for/ })).toHaveCount(0);

    expect(await counts(eventId)).toEqual({ bookings: 1, plusOnes: 1 });

    // Direct POST for B: refused, nothing created.
    const res = await page.request.post(`/api/performances/${perfB}/plus-ones`);
    expect(res.status()).toBe(409);
    expect((await res.json()).error).toBe("You're already Hrithik's +1 for this show. One person can support one artist per show.");
    expect(await counts(eventId)).toEqual({ bookings: 1, plusOnes: 1 });
  } finally {
    await cleanup(eventId);
  }
});
