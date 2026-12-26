import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { expectIsolatedShot } from "./helpers/isolated-shot";

/**
 * Batch 3 item 2 (Hitesh, 23 Dec 2026) - pay at the door: unpaid seats are
 * released 30 minutes before the start. All data is answered by page.route
 * (T8): no QA rows are read or written, persona state is never touched.
 *   - door screen (Omkar): "Unpaid seats are released at 6:30 pm." and
 *     "Wait 15 more minutes" once (then 6:45 pm, button gone);
 *   - scanning a released ticket with seats left: "Released at 6:30 pm. Seats
 *     left: 3" above "Collect ₹500 for all 1 seats"; "Paid, let in" resends
 *     with entryPaid: true and the person is let in;
 *   - a released ticket with not enough seats: a clear refusal banner;
 *   - My Tickets (Atul): "Reach the door and pay by 6:30 pm. After that your
 *     seats are released." on an unpaid pay-at-door ticket, and the late
 *     booking wording when booked less than 30 min before the start.
 * The rule (boundaries, time zones, who is never released, re-claim without
 * overselling) is scripts/door-release*.test.ts.
 */

const EVENT = "evt-b3-door-release";
// 14 Mar 2030, 19:00 IST start -> release 18:30 IST (13:00 UTC).
const DATE = "2030-03-14T00:00:00.000Z";
const RELEASED_AT = "2030-03-14T13:00:00.000Z";
const AT = "2030-03-14T13:20:00.000Z";
const LATE = "AFA-3456-7890";
const FULL = "AFA-3456-7891";

test.describe("Batch 3 item 2 - door screen: release time, wait 15, released tickets", () => {
  test.use({ storageState: authFile("omkar") });

  test("[B3-2 door] release line, Wait 15 more minutes once, late arrival let in after payment, refusal when full", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    const posts: { code: string; entryPaid?: boolean }[] = [];
    const extends_: unknown[] = [];
    await page.route(`**/api/events/${EVENT}/owner**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: EVENT, title: "B3 Door Show", paymentMode: "PAY_AT_ENTRY", date: DATE, startTime: "19:00", endTime: "21:00", doorReleaseExtraMin: 0 }) })
    );
    await page.route(`**/api/events/${EVENT}/attendees**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 0, checkedIn: 0, attendees: [] }) })
    );
    await page.route(`**/api/events/${EVENT}/door-release`, (route) => {
      extends_.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, doorReleaseExtraMin: 15, releaseAt: "2030-03-14T13:15:00.000Z", releaseAtLabel: "6:45 pm" }) });
    });
    await page.route(`**/api/events/${EVENT}/checkin`, (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 2, checkedIn: 0, people: 2, checkedInPeople: 0, checkInOpen: true }) });
      }
      const body = route.request().postDataJSON() as { code: string; entryPaid?: boolean };
      posts.push(body);
      if (body.code === FULL) {
        return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, reason: "DOOR_RELEASED_FULL", released: { at: RELEASED_AT, seatsLeft: 0 }, attendeeName: "Atul", message: "Released at 6:30 pm. Seats left: 0. Not enough seats left for this booking: do not admit." }) });
      }
      if (!body.entryPaid) {
        return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, reason: "PAYMENT_DUE", amount: 500, seatCount: 1, attendeeName: "Atul", released: { at: RELEASED_AT, seatsLeft: 3 }, message: "Released at 6:30 pm. Seats left: 3. Collect ₹500 for all 1 seats." }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, attendeeName: "Atul", seats: { General: 1 }, admit: 1, payment: { kind: "alreadyPaid", amount: 500, at: AT }, guests: [], checkedInAt: AT }) });
    });

    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT}/checkin`);
    const input = page.getByPlaceholder("e.g., AFA-7K3M-Q9TX");
    await expect(input).toBeVisible({ timeout: 20_000 });

    // Release time and the one "Wait 15 more minutes".
    const releaseAt = page.locator("[data-afa-door-release-at]");
    await expect(releaseAt).toHaveText("Unpaid seats are released at 6:30 pm.");
    const waitMore = page.locator("[data-afa-door-wait-more]");
    await expect(waitMore).toHaveText("Wait 15 more minutes");
    // 1440: grayscaleText, or the first page of a fresh browser shoots LCD
    // text and later pages grayscale text (short test 51667794060, see
    // helpers/isolated-shot.ts). 390 is never LCD and keeps its baselines.
    await expectIsolatedShot(page.locator("[data-afa-door-release]"), `door-release-bar-${vp}.png`, { grayscaleText: !isMobile });
    await waitMore.click();
    await expect(releaseAt).toHaveText("Unpaid seats are released at 6:45 pm.");
    await expect(waitMore).toHaveCount(0);
    expect(extends_).toEqual([{ action: "extend" }]);

    // Late arrival, seats left: released line above the usual collect.
    const checkIn = page.getByRole("button", { name: "Check In", exact: true });
    const due = page.locator("[data-afa-door-payment-due]");
    await input.fill(LATE);
    await checkIn.click();
    await expect(due).toBeVisible();
    await expect(due.locator("[data-afa-door-released]")).toHaveText("Released at 6:30 pm. Seats left: 3"); // batch 4 D item 3: was 18:30 (one clock style)
    await expect(due.locator("[data-afa-door-collect]")).toHaveText("Collect ₹500 for all 1 seats");
    await expectIsolatedShot(due, `door-release-late-${vp}.png`, { grayscaleText: !isMobile });
    await due.locator("[data-afa-door-paid]").click();
    const banner = page.locator("[data-afa-checkin-result]");
    await expect(banner).toHaveAttribute("data-afa-checkin-result", "ok");
    expect(posts).toEqual([{ code: LATE }, { code: LATE, entryPaid: true }]);
    await banner.click();

    // Released and not enough seats: refusal, no collect step.
    // The page ignores scans for 1.5 s after the last one (camera cooldown).
    await input.fill(FULL);
    await expect(async () => {
      await checkIn.click();
      await expect(banner).toHaveAttribute("data-afa-checkin-result", "DOOR_RELEASED_FULL", { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await expect(banner).toContainText("Released at 6:30 pm. Seats left: 0. Not enough seats left for this booking: do not admit.");
    await expect(due).toHaveCount(0);
    await page.screenshot({ path: `test-results/b3-door-release-full-${vp}.png`, fullPage: false });
  });
});

function ticket(id: string, doorRelease: { at: string; late: boolean } | null, createdAt: string) {
  return {
    id,
    seats: { General: 1 },
    seatLabels: [],
    tierNames: ["General"],
    totalAmount: 500,
    bookingFeeAmount: 0,
    status: "CONFIRMED",
    expiresAt: null,
    createdAt,
    cancelledAt: null,
    refundAmount: null,
    checkedInAt: null,
    entryPaidAt: null,
    usedAtDoor: false,
    doorRelease,
    paymentMethod: "AT_ENTRY",
    attendance: "RESERVED",
    upiPaidMarkedAt: null,
    ticketCode: null,
    companionTags: [],
    refundInfo: null,
    event: { id: `evt-${id}`, title: `B3 door ${id}`, date: DATE, startTime: "19:00", endTime: "21:00", type: "OPEN_MIC", posterImage: null, organiser: { orgName: "E2E Org" }, venue: { name: "E2E Venue", city: "Pune" } },
  };
}

test.describe("Batch 3 item 2 - My Tickets: pay-at-door release time", () => {
  test.use({ storageState: authFile("atul") });

  test("[B3-2 ticket] unpaid pay-at-door ticket says when to pay by; late booking says the show start", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    const rows = [
      ticket("e2e-b3-door-normal", { at: RELEASED_AT, late: false }, "2030-03-01T10:00:00.000Z"),
      ticket("e2e-b3-door-late", { at: "2030-03-14T13:30:00.000Z", late: true }, "2030-03-14T13:10:00.000Z"),
    ];
    await page.route("**/api/bookings/my**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) }));
    await page.route("**/api/companions/mine**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
    await gotoDashboard(page, "/tickets");

    const notes = page.locator("[data-afa-door-release-note]");
    await expect(notes).toHaveCount(2, { timeout: 20_000 });
    await expect(notes.nth(0)).toHaveText("Reach the door and pay by 6:30 pm. After that your seats are released.");
    await expect(notes.nth(1)).toHaveText("You booked less than 30 minutes before the start: reach the door and pay by 7:00 pm, when the show starts. After that your seats are released.");
    await page.screenshot({ path: `test-results/b3-ticket-door-release-${vp}.png`, fullPage: true });
  });
});

/**
 * Batch 4 A2 item 3 (25 Dec 2026) - the door list printed "No-show" for an
 * unpaid door seat released 30 min before the start. The attendees API now
 * sends `released` (isDoorReleased, guests counted) and the row says
 * "Released"; the counts add "Released N" in people, nobody twice. Stored
 * data stays NO_SHOW. Mocked (T8): no rows read or written.
 */
test.describe("Batch 4 A2 item 3 - door list: Released", () => {
  test.use({ storageState: authFile("omkar") });

  test("[B4-A2 door list] a released unpaid seat says Released, a real no-show stays No-show, counts in people", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const row = (over: Record<string, unknown>) => ({ ticketCode: null, seatLabel: null, checkedInAt: null, paymentMethod: "AT_ENTRY", amountDueAtEntry: 0, companions: [], ...over });
    const attendees = [
      row({ bookingId: "b4a2-rel", name: "Released Guest", seats: { General: 3 }, attendance: "NO_SHOW", released: true, amountDueAtEntry: 1500 }),
      row({ bookingId: "b4a2-ns", name: "Absent Guest", seats: { General: 1 }, attendance: "NO_SHOW", released: false }),
      row({ bookingId: "b4a2-res", name: "Waiting Guest", seats: { General: 2 }, attendance: "RESERVED", released: false }),
    ];
    await page.route(`**/api/events/${EVENT}/owner**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: EVENT, title: "B3 Door Show", paymentMode: "PAY_AT_ENTRY", date: DATE, startTime: "19:00", endTime: "21:00", doorReleaseExtraMin: 0 }) })
    );
    await page.route(`**/api/events/${EVENT}/attendees**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 3, checkedIn: 0, reserved: 2, attended: 0, noShow: 1, released: 3, canMarkNoShow: false, attendees }) })
    );
    await page.route(`**/api/events/${EVENT}/checkin`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 3, checkedIn: 0, people: 6, checkedInPeople: 0, checkInOpen: true }) })
    );
    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT}/checkin`);
    await page.getByRole("button", { name: /Attendee List/ }).click({ timeout: 20_000 });
    await expect(page.locator("[data-afa-attendance-counts]")).toHaveText("People: Reserved 2 · Attended 0 · No-show 1 · Released 3");
    await expect(page.locator('[data-afa-attendance="RELEASED"]')).toHaveText("Released");
    await expect(page.locator('[data-afa-attendance="RELEASED"]')).toHaveCount(1);
    await expect(page.locator('[data-afa-attendance="NO_SHOW"]')).toHaveText("No-show");
    await expect(page.locator('[data-afa-attendance="RESERVED"]')).toHaveCount(1);
  });
});
