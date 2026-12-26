import type { Page } from "@playwright/test";
import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";
import { contrastOf } from "./helpers/contrast";

/**
 * D1 (Hitesh, 8 Nov) - "Pay at entry" + attendance tracking.
 *
 * Omkar (organiser) creates a priced PAY_AT_ENTRY event; Atul (audience)
 * reserves 1 seat and then 1 more, which joins his ticket (BUG-2612-010:
 * one ticket per person); a second guest holds 1 seat. The event page
 * shows "pay <organiser> at entry", the no-collect line and a Reserve
 * button (no Pay/checkout); My Tickets shows the "Pay at entry" badge.
 * On the show day, before the door release, Omkar checks the first booking
 * in from the guest list (Attended). Then the show has started: the second
 * guest, still unpaid, was released 30 min before the start (batch 3,
 * owner's rule) and reads No-show by itself; Omkar marks a free booking
 * No-show with the row button.
 *
 * Regression shape: on origin/qa there is no paymentMode, a priced event
 * is refused while the paid switch is off and nothing renders the
 * pay-at-entry line, so this fails; on the branch it passes.
 *
 * Needs migration 20261108180000_add_pay_at_entry_attendance on QA.
 * Writes data: one event + its bookings, all deleted in finally (T6).
 * Persona state (city, profile, roles) is never touched.
 */
test.use({ storageState: authFile("omkar") });

function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const MIN_MS = 60_000;
const IST_OFFSET_MS = 330 * MIN_MS;

/** India-time day (stored as UTC midnight, like the create form) and "HH:MM" of an instant. */
function istClock(at: Date): { date: Date; startTime: string; dayKey: string } {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  const dayKey = `${ist.getUTCFullYear()}-${p(ist.getUTCMonth() + 1)}-${p(ist.getUTCDate())}`;
  return { date: new Date(`${dayKey}T00:00:00Z`), startTime: `${p(ist.getUTCHours())}:${p(ist.getUTCMinutes())}`, dayKey };
}

/**
 * A start TODAY (India time) far enough ahead that no pay-at-door seat is
 * due for release during the check-in part (release = start - 30 min):
 * 45 min from now, or 23:59 when that would cross midnight. Near midnight
 * India time, when even 23:59 is too close, the spec stops with a message.
 */
function showTodayAhead(now: Date): { date: Date; startTime: string } {
  const today = istClock(now);
  const ahead = istClock(new Date(now.getTime() + 45 * MIN_MS));
  if (ahead.dayKey === today.dayKey) return ahead;
  const lastStart = new Date(`${today.dayKey}T23:59:00+05:30`);
  if (lastStart.getTime() - 30 * MIN_MS - now.getTime() >= 10 * MIN_MS) return { date: today.date, startTime: "23:59" };
  throw new Error(
    `[D1] it is ${today.startTime} India time: no start today leaves 10 min before the 30-min door release. Run this spec after 00:00 India time.`
  );
}

/** Reloads the check-in page and opens the guest list. */
async function openAttendeeList(page: Page, eventId: string) {
  await gotoDashboard(page, `/dashboard/organiser/events/${eventId}/checkin`);
  await page.getByRole("button", { name: /Attendee list/i }).click();
  await expect(page.locator("[data-afa-attendance-counts]")).toBeVisible();
}

test("[D1] pay-at-entry: reserve 2 seats, ticket says pay at entry, check-in = Attended, second booking No-show @needs-db", async ({ page, browser, isMobile }) => {
  test.setTimeout(120_000);
  const vp = isMobile ? 390 : 1440;
  const title = `E2E D1 Pay at entry ${vp} ${Date.now()}`;
  let eventId: string | null = null;

  try {
    // --- Omkar creates a priced PAY_AT_ENTRY event (draft), approved via DB ---
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const create = await page.request.post("/api/events", {
      data: {
        title,
        description: "D1 e2e - pay the organiser at the venue.",
        type: "OPEN_MIC",
        date: ymd(future),
        startTime: "19:00",
        endTime: "21:00",
        isFree: false,
        ticketPrice: 300,
        totalSeats: 20,
        paymentMode: "PAY_AT_ENTRY",
      },
    });
    expect(create.status(), await create.text()).toBeLessThan(300);
    const created = await create.json();
    eventId = (created.event?.id ?? created.id) as string;
    expect(eventId).toBeTruthy();

    const orgName = await withQaDb(async (db) => {
      await db.query(`UPDATE "Event" SET status = 'APPROVED' WHERE id = $1`, [eventId]);
      const { rows } = await db.query<{ paymentMode: string; orgName: string }>(
        `SELECT e."paymentMode", o."orgName" FROM "Event" e JOIN "Organiser" o ON o.id = e."organiserId" WHERE e.id = $1`,
        [eventId]
      );
      expect(rows[0].paymentMode).toBe("PAY_AT_ENTRY");
      return rows[0].orgName;
    });

    // --- Atul: event page CTA, then reserve 2 seats + 1 seat ---
    const atulCtx = await browser.newContext({ storageState: authFile("atul") });
    const atul = await atulCtx.newPage();
    try {
      await useRuleViewport(atul, isMobile);
      await atul.goto(`/events/${eventId}`);
      // #844 (BUG-2612-044/050): short headline + "who to pay" line below it.
      await expect(atul.locator("[data-afa-price-headline]").filter({ hasText: "₹300 · Pay at entry" }).first()).toBeVisible();
      await expect(atul.locator("[data-afa-pay-organiser-line]").filter({ hasText: `Pay ${orgName} at the venue (cash/UPI)` }).first()).toBeVisible();
      await expect(atul.getByText("AforAudience does not collect this payment.").first()).toBeVisible();
      await expect(atul.getByRole("link", { name: "Reserve", exact: true }).first()).toBeVisible();
      await expect(atul.getByText("Booking opens soon")).toHaveCount(0);
      await expect(atul.getByText(/Secure payment by Razorpay/)).toHaveCount(0);
      await atul.screenshot({ path: `test-results/d1-event-cta-${vp}.png`, fullPage: false });

      const five = await atul.request.post("/api/bookings", { data: { eventId, seats: { General: 5 } } });
      expect(five.status(), "pay-at-entry is capped at 4 seats").toBe(400);

      const first = await atul.request.post("/api/bookings", { data: { eventId, seats: { General: 1 } } });
      expect(first.status(), await first.text()).toBe(201);
      const firstBody = await first.json();
      expect(firstBody.payment).toBeUndefined();
      expect(firstBody.booking.status).toBe("CONFIRMED");
      expect(firstBody.booking.paymentMethod).toBe("AT_ENTRY");
      expect(firstBody.booking.bookingFeeAmount).toBe(0);
      expect(firstBody.booking.totalAmount).toBe(300);

      // BUG-2612-010 (Hitesh, 14 Dec) - one ticket per person: Atul's next
      // seat joins his existing booking (same id + ticket code), ₹600 total.
      const second = await atul.request.post("/api/bookings", { data: { eventId, seats: { General: 1 } } });
      expect(second.status(), await second.text()).toBe(201);
      const secondBody = await second.json();
      expect(secondBody.merged).toBe(true);
      expect(secondBody.booking.id).toBe(firstBody.booking.id);
      expect(secondBody.booking.ticketCode).toBe(firstBody.booking.ticketCode);
      expect(secondBody.booking.seats).toEqual({ General: 2 });
      expect(secondBody.booking.totalAmount).toBe(600);

      // My Tickets: badge, no Pay button.
      await gotoDashboard(atul, "/tickets");
      await expect(atul.locator("[data-afa-pay-at-entry-badge]").filter({ hasText: "Pay at entry · ₹600" }).first()).toBeVisible();
      // S1b-c1 - the pay-at-entry ticket notice says AFA never collects.
      await expect(atul.locator("[data-afa-direct-pay-disclosure]").filter({ hasText: "Pay the organiser at the venue. AFA doesn't collect this money." }).first()).toBeVisible();
      await expect(atul.getByRole("button", { name: /^Pay/ })).toHaveCount(0);
    } finally {
      await atulCtx.close();
    }

    // A second guest's 1-seat pay-at-entry booking (Hrithik, inserted
    // directly) - Atul's seats are one ticket now (BUG-2612-010), so the
    // no-show row needs another person.
    await withQaDb(async (db) => {
      await db.query(
        `INSERT INTO "Booking" (id, "userId", "eventId", seats, "totalAmount", "subtotalAmount", status, "paymentMethod")
         SELECT $1, u.id, $2, '{"General": 1}', 300, 300, 'CONFIRMED', 'AT_ENTRY' FROM "User" u WHERE u.email = 'hrithik.artist@aforaudience.qa'`,
        [`e2e-d1-second-guest-${vp}-${Date.now()}`, eventId]
      );
    });

    // --- Show day, before the release time: Omkar's guest list (check in) ---
    // Batch 3 (owner's rule): unpaid pay-at-door seats are released 30 min
    // before the start, so the check-in part runs TODAY (India time) with the
    // start far enough ahead that nothing is due for release yet.
    const showDay = showTodayAhead(new Date());
    await withQaDb(async (db) => {
      await db.query(
        `UPDATE "Event" SET date = $2, "startTime" = $3, "endTime" = '23:59' WHERE id = $1`,
        [eventId, showDay.date, showDay.startTime]
      );
    });

    await useRuleViewport(page, isMobile);
    await gotoDashboard(page, `/dashboard/organiser/events/${eventId}/checkin`);
    await page.getByRole("button", { name: /Attendee list/i }).click();
    await expect(page.locator("[data-afa-due-at-entry]").filter({ hasText: "Due at entry: ₹600" })).toBeVisible();
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Reserved 3"); // BUG-2612-011: people (2 + 1 seats), not 2 bookings

    await page.locator("[data-afa-row-checkin]").first().click();
    // B7 (23 Dec rule: the first person in pays for the whole booking) - the
    // door asks for the money first: collect ₹600 for both seats, nobody is
    // counted as in until it is paid.
    const due = page.locator("[data-afa-door-payment-due]");
    await expect(due).toBeVisible();
    await expect(due.locator("[data-afa-door-collect]")).toHaveText("Collect ₹600 for all 2 seats");
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Attended 0");
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Reserved 3");
    const beforePaid = await withQaDb(async (db) => {
      const { rows } = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM "Booking" WHERE "eventId" = $1 AND (attendance = 'ATTENDED' OR "checkedInAt" IS NOT NULL)`,
        [eventId]
      );
      return rows[0].n;
    });
    expect(beforePaid, "nobody is checked in before the door marks it paid").toBe(0);
    // Staff tapped a list row: the payment box (and its Paid button) must be
    // on screen without scrolling.
    const vpSize = page.viewportSize()!;
    for (const box of [await due.boundingBox(), await due.locator("[data-afa-door-paid]").boundingBox()]) {
      expect(box, "payment box rendered").not.toBeNull();
      expect(box!.y, "payment box top inside the viewport").toBeGreaterThanOrEqual(0);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height, "payment box bottom inside the viewport").toBeLessThanOrEqual(vpSize.height);
      expect(box!.x + box!.width, "payment box inside the viewport width").toBeLessThanOrEqual(vpSize.width);
    }
    await page.screenshot({ path: `test-results/d1-door-payment-due-${vp}.png`, fullPage: false });
    await due.locator("[data-afa-door-paid]").click();
    await expect(due).toHaveCount(0);
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Attended 2"); // the 2-seat booking
    // BUG-2612-011 - header counts people (2 + 1 seats) and then tickets.
    await expect(page.locator("[data-afa-checkin-count]")).toHaveText("2 of 3 people checked in · 2 tickets");
    // BUG-2612-011 - a checked-in row stays readable on the dark theme (it
    // used a light mint fill under light text): name visible, real contrast.
    const inRowName = page.locator('[data-afa-checkin-row="in"] p').first();
    await expect(inRowName).toBeVisible();
    expect(await contrastOf(inRowName), "checked-in row name contrast").toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: `test-results/d1-guest-list-${vp}.png`, fullPage: false });

    // --- The show started 1 hour ago: the second guest, still unpaid, was
    // released 30 min before the start. Batch 4 A2 item 3: a released guest
    // counts under "Released" only (people, not bookings: 1 seat) and the
    // row says RELEASED, not No-show ---
    const started = istClock(new Date(Date.now() - 60 * 60 * 1000));
    await withQaDb(async (db) => {
      await db.query(
        `UPDATE "Event" SET date = $2, "startTime" = $3, "endTime" = '23:59' WHERE id = $1`,
        [eventId, started.date, started.startTime]
      );
    });
    await openAttendeeList(page, eventId!);
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("No-show 0");
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Released 1");
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Reserved 0");
    await expect(page.locator('[data-afa-attendance="RELEASED"]')).toHaveCount(1);
    await expect(page.locator('[data-afa-attendance="NO_SHOW"]')).toHaveCount(0);
    await expect(page.locator("[data-afa-row-no-show]"), "a released booking has no No-show button").toHaveCount(0);

    // The No-show button, on a booking it still applies to: a free door
    // ticket (never released) made by the test for Shahrukh.
    const freeId = `e2e-d1-free-guest-${vp}-${Date.now()}`;
    await withQaDb(async (db) => {
      await db.query(
        `INSERT INTO "Booking" (id, "userId", "eventId", seats, "totalAmount", "subtotalAmount", status, "paymentMethod")
         SELECT $1, u.id, $2, '{"General": 1}', 0, 0, 'CONFIRMED', 'AT_ENTRY' FROM "User" u WHERE u.email = 'shahrukh.artist@aforaudience.qa'`,
        [freeId, eventId]
      );
    });
    await openAttendeeList(page, eventId!);
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Reserved 1");
    await expect(page.locator("[data-afa-row-no-show]")).toHaveCount(1);
    await page.locator("[data-afa-row-no-show]").first().click();
    // Only the free ticket counts as No-show; the released guest stays under Released.
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("No-show 1");
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Released 1");
    await expect(page.locator("[data-afa-attendance-counts]")).toContainText("Reserved 0");
    await page.screenshot({ path: `test-results/d1-guest-list-started-${vp}.png`, fullPage: false });

    const states = await withQaDb(async (db) => {
      const { rows } = await db.query<{ id: string; attendance: string; checkedInAt: Date | null; totalAmount: number }>(
        `SELECT id, attendance, "checkedInAt", "totalAmount" FROM "Booking" WHERE "eventId" = $1 AND "totalAmount" <> 300 ORDER BY "totalAmount" DESC`,
        [eventId]
      );
      return rows;
    });
    // The two bookings the organiser acted on: Atul's (checked in) and the
    // free one (marked No-show). The released one shows as Released on screen
    // (checked above; stored data may stay NO_SHOW); the cron may or may not have written it yet.
    expect(states.map((r) => r.attendance).sort()).toEqual(["ATTENDED", "NO_SHOW"]);
    expect(states.find((r) => r.attendance === "ATTENDED")?.checkedInAt).toBeTruthy();
    expect(states.find((r) => r.attendance === "NO_SHOW")?.id).toBe(freeId);
  } finally {
    if (eventId) {
      await withQaDb(async (db) => {
        // No Notification table on QA: a failing DELETE there would abort this
        // transaction and roll the whole cleanup back.
        await db.query(`DELETE FROM "Booking" WHERE "eventId" = $1`, [eventId]);
        await db.query(`DELETE FROM "TicketTier" WHERE "eventId" = $1`, [eventId]);
        await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
      });
    }
  }
});
