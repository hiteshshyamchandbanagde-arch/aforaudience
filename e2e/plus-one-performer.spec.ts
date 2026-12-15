import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-017 rule 2 (Hitesh, 15 Dec 2026) - an artist performing in a show
 * can't be another performer's +1 in that show.
 *
 * Hrithik (artist) is on the lineup of a show with Shahrukh; each needs 3
 * supporters. Signed in as Hrithik:
 *   - no "I'll be there" button on any row, the +1 count shows instead;
 *   - a direct POST for Shahrukh's slot is refused with 409 and the rule's
 *     message, and creates no booking and no PlusOne;
 *   - once Hrithik's slot is cancelled, Shahrukh's button is back.
 *
 * Regression shape: on origin/qa Shahrukh's row shows the button and the
 * POST returns 200 with a new comp booking and PlusOne.
 *
 * Writes data: one event, two performances (+ anything a regressed POST
 * creates) - all deleted in finally (T6). Persona state is never touched.
 */
test.use({ storageState: authFile("hrithik") });

const ARTIST_A = "qa-demo-artist-full-role"; // Hrithik (signed in)
const ARTIST_B = "qa-demo-artist-partial-role"; // Shahrukh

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

test("[BUG-2612-017] a performer on the lineup sees no +1 button, a direct POST is refused @needs-db", async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  const vp = isMobile ? 390 : 1440;
  const eventId = `e2e-plus-one-performer-${vp}`;
  const perfA = `${eventId}-perf-a`;
  const perfB = `${eventId}-perf-b`;

  await cleanup(eventId);
  try {
    await withQaDb(async (db) => {
      await db.query(
        `INSERT INTO "Event" (id, "organiserId", "venueId", title, description, type, status, date, "startTime", "endTime", "isFree", "totalSeats", "availableSeats", "maxSeatsPerBooking", "plusOnesRequired", "updatedAt")
         VALUES ($1, 'e2efixtureorg0001org', 'qa-venue-08', 'E2E Fixture: Performer Not A +1', 'A free show the plus-one-performer spec creates and deletes.', 'OPEN_MIC', 'APPROVED',
                 date_trunc('day', now()) + interval '60 days', '19:00', '21:00', true, 50, 50, 4, 3, now())`,
        [eventId]
      );
      await db.query(`INSERT INTO "Performance" (id, "eventId", "artistId", slot, duration) VALUES ($1, $2, $3, 1, 10), ($4, $2, $5, 2, 10)`, [perfA, eventId, ARTIST_A, perfB, ARTIST_B]);
    });

    await useRuleViewport(page, isMobile);
    await page.goto(`/events/${eventId}/`);
    const rowA = page.locator(".afa-event-lineup-row").filter({ hasText: "Hrithik", visible: true }).first();
    const rowB = page.locator(".afa-event-lineup-row").filter({ hasText: "Shahrukh", visible: true }).first();
    await expect(rowB.getByTestId("plus-one-count")).toHaveText("+1 · 0/3", { timeout: 20_000 });
    await expect(rowA.getByTestId("plus-one-count")).toHaveText("+1 · 0/3");
    await expect(page.getByRole("button", { name: /I.ll be there for/ })).toHaveCount(0);
    await page.screenshot({ path: `test-results/plus-one-performer-${vp}.png`, fullPage: false });

    // Direct POST for Shahrukh: refused, nothing created.
    const res = await page.request.post(`/api/performances/${perfB}/plus-ones`);
    expect(res.status()).toBe(409);
    expect((await res.json()).error).toBe("You're performing in this show, so you can't be a +1.");
    expect(await counts(eventId)).toEqual({ bookings: 0, plusOnes: 0 });

    // A cancelled slot is no longer "on the lineup": Shahrukh's button comes back.
    await withQaDb((db) => db.query(`UPDATE "Performance" SET "cancelledAt" = now() WHERE id = $1`, [perfA]));
    await page.reload();
    await expect(rowB.getByRole("button", { name: /I.ll be there for/ })).toBeVisible({ timeout: 20_000 });
  } finally {
    await cleanup(eventId);
  }
});
