import type { ClientBase } from "pg";

/**
 * The suite's numbered-seat PAY_AT_ENTRY event (test/e2e-paid-off, 5 Dec 2026).
 *
 * QA mirrors prod with Paid bookings OFF (decision 1 Dec). "Jaipur Mic Gala
 * 100" is an online-paid event, so with the switch off its page shows
 * "Booking opens soon" and its seat page sends you back: every spec that
 * walked event page -> seat map -> book on it went red (16 failures, 9 specs).
 * The seat-map behaviour those specs check does not depend on how the
 * booking is paid, so they now run here: same Jaipur venue (its 10 x 10
 * numbered seats, one "General" zone), same ₹250 price, paid at the venue.
 * Jaipur itself is left as it is for the specs that need an online-paid
 * event (ticket-tier, ticket-actions, unfinished-checkout).
 *
 * Owned by the e2e fixture organiser, so it never collides with Hitesh's
 * manual test events on QA or a persona's tickets. (Don't name those events
 * here: seed-health's BUG-2610-034 check reads every e2e file and would
 * count a mention as a spec relying on them.)
 *
 * Two seats are always held (FIXTURE_HELD_SEATS, a CONFIRMED pay-at-entry
 * booking by the fixture organiser's user), so the seat-availability check
 * has taken seats to look at, the way Jaipur had Hitesh's and Atul's.
 *
 * global-setup.ts calls ensurePayAtEntrySeatsFixture on every run that has
 * the QA database (idempotent); upcoming-fixtures.ts keeps it dated ahead.
 */
export const PAE_SEATS_EVENT_ID = "e2e-pae-seats-event-01";
export const PAE_SEATS_EVENT_TITLE = "E2E Fixture: Pay at Entry Seats";

const ORGANISER_ID = "e2efixtureorg0001org";
const ORGANISER_USER_ID = "e2efixtureorguser01";
// scripts/qa-seed.ts jaipurVenueId: NUMBERED, rows A-J x seats 1-10, zone "General".
const VENUE_ID = "qa-jaipur-venue-0001";
const TOTAL_SEATS = 100;
const PRICE = 250;
const HELD_BOOKING_ID = "e2e-pae-seats-held-01";

/** Seats the fixture's own booking holds: drawn as taken on the map. */
export const FIXTURE_HELD_SEATS = ["A1", "A2"] as const;

/**
 * Creates or repairs the fixture. On an existing row only the fields the
 * specs rely on are put back (status, payment mode, price, venue); the date
 * is left to keepFixturesUpcoming. Bookings other than the held one (a
 * crashed run, a manual click on QA) are removed, so seats never run out.
 */
export async function ensurePayAtEntrySeatsFixture(client: ClientBase): Promise<void> {
  await client.query(
    `INSERT INTO "Event" (id, "organiserId", "venueId", title, description, type, status, "paymentMode", date, "startTime", "endTime",
                          "isFree", "ticketPrice", "totalSeats", "availableSeats", "updatedAt")
     VALUES ($1, $2, $3, $4, 'A numbered-seat show paid at the venue. The e2e suite keeps it (helpers/pay-at-entry-fixture.ts).',
             'LINEUP', 'APPROVED', 'PAY_AT_ENTRY', date_trunc('day', now()) + interval '60 days', '18:30', '21:00',
             false, NULL, $5, $5, now())
     ON CONFLICT (id) DO UPDATE
       SET "organiserId" = EXCLUDED."organiserId", "venueId" = EXCLUDED."venueId", title = EXCLUDED.title,
           status = 'APPROVED', "paymentMode" = 'PAY_AT_ENTRY', "isFree" = false, "ticketPrice" = NULL,
           "totalSeats" = EXCLUDED."totalSeats", "updatedAt" = now()`,
    [PAE_SEATS_EVENT_ID, ORGANISER_ID, VENUE_ID, PAE_SEATS_EVENT_TITLE, TOTAL_SEATS]
  );
  await client.query(
    `INSERT INTO "TicketTier" (id, "eventId", "sectionName", level, price, "totalSeats")
     VALUES ($1, $2, 'General', '', $3, $4)
     ON CONFLICT (id) DO UPDATE SET "sectionName" = 'General', level = '', price = EXCLUDED.price, "totalSeats" = EXCLUDED."totalSeats"`,
    [`${PAE_SEATS_EVENT_ID}-tier-general`, PAE_SEATS_EVENT_ID, PRICE, TOTAL_SEATS]
  );

  // Stray bookings out (PlusOne does not cascade; BookingSeat and Payment do).
  await client.query(
    `DELETE FROM "PlusOne" WHERE "bookingId" IN (SELECT id FROM "Booking" WHERE "eventId" = $1 AND id <> $2)`,
    [PAE_SEATS_EVENT_ID, HELD_BOOKING_ID]
  );
  await client.query(`DELETE FROM "Booking" WHERE "eventId" = $1 AND id <> $2`, [PAE_SEATS_EVENT_ID, HELD_BOOKING_ID]);

  const amount = PRICE * FIXTURE_HELD_SEATS.length;
  await client.query(
    `INSERT INTO "Booking" (id, "userId", "eventId", seats, "totalAmount", "subtotalAmount", status, "paymentMethod", "ticketCode")
     VALUES ($1, $2, $3, '{}', $4, $4, 'CONFIRMED', 'AT_ENTRY', 'E2EPAEHELD01')
     ON CONFLICT (id) DO UPDATE SET status = 'CONFIRMED', "paymentMethod" = 'AT_ENTRY', "expiresAt" = NULL`,
    [HELD_BOOKING_ID, ORGANISER_USER_ID, PAE_SEATS_EVENT_ID, amount]
  );
  for (const label of FIXTURE_HELD_SEATS) {
    await client.query(
      `INSERT INTO "BookingSeat" (id, "bookingId", "seatId") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [`${HELD_BOOKING_ID}-${label}`, HELD_BOOKING_ID, `${VENUE_ID}-${label}`]
    );
  }
  await client.query(`UPDATE "Event" SET "availableSeats" = $2 WHERE id = $1`, [
    PAE_SEATS_EVENT_ID,
    TOTAL_SEATS - FIXTURE_HELD_SEATS.length,
  ]);
}
