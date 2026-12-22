import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * G4a (22 Dec 2026) - venue bookings polish:
 * - BUG-2612-043 Upcoming vs Past by event date, each booking once
 * - BUG-2612-040 empty state for an owner with no bookings
 * - BUG-2612-038 Bookings badge clears after "Confirm payment received"
 * - BUG-2612-036 cash-only booking: no UTR / UPI wording; no Expires once marked paid
 * - BUG-2612-046 My Venues card shows the rate once ("₹2,000/hr", no "Hourly" twice)
 *
 * The spec owns its data (testing-rules T8): every API the checks read is
 * answered by page.route with synthetic rows, and every write (mark paid,
 * confirm received) is answered here too, so nothing on QA changes.
 * As Vinayak (venue owner) and Omkar (organiser side). At 390 and 1440.
 */

const DAY = 24 * 60 * 60 * 1000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

function booking(id: string, over: Record<string, unknown>) {
  return {
    id,
    fromDate: iso(5),
    toDate: iso(5),
    amount: 6000,
    status: "CONFIRMED",
    createdAt: iso(-10),
    directPayStatus: null,
    expiresAt: null,
    venue: { id: "e2e-g4a-venue", name: "E2E G4a Hall", city: "Pune", capacity: 80, rateType: "HOURLY", hourlyRate: 2000, dailyRate: null, minDurationHours: 2 },
    organiser: { orgName: "E2E G4a Org" },
    event: { id: `ev-${id}`, title: `E2E G4a ${id}`, date: iso(5), startTime: "20:00", endTime: "23:00", totalSeats: 60 },
    ...over,
  };
}

function directPayItem(id: string, over: Record<string, unknown>) {
  return {
    id,
    status: "PENDING",
    amount: 7500,
    fromDate: iso(5),
    directPayStatus: "PAID_MARKED",
    payerReference: null,
    paidMarkedAt: iso(-1),
    expiresAt: iso(2),
    confirmedAt: null,
    directRefundStatus: null,
    cancelledBy: null,
    cancelledAt: null,
    refundReceivedAt: null,
    venue: { name: "E2E Cash Stage", city: "Pune" },
    organiser: { orgName: "E2E G4a Org" },
    payee: { name: "E2E Owner", venueName: "E2E Cash Stage", upiId: null, upiQrUrl: null },
    ...over,
  };
}

/**
 * gotoDashboard waits for the animated loader; the page can still be waiting
 * on the session after that (each real call - session, badges - can take
 * seconds on a cold function), so wait for the page title too, with the same
 * 30 s allowance, before the short-timeout checks.
 */
async function open(page: Page, url: string) {
  await gotoDashboard(page, url);
  await expect(page.locator("h1[data-afa-page-title]")).toBeVisible({ timeout: 30_000 });
}

async function mockBookings(page: Page, get: () => unknown[]) {
  await page.route("**/api/venues/my-bookings**", (route) => route.fulfill({ json: get() }));
}

async function mockDirectPay(page: Page, get: () => { asOrganiser: unknown[]; asOwner: unknown[] }) {
  await page.route("**/api/venue-bookings/direct-pay", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    return route.fulfill({ json: get() });
  });
}

test.describe("venue owner", () => {
  test.use({ storageState: authFile("vinayak") });
  test.beforeEach(async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
  });

  test("[BUG-2612-043] Upcoming vs Past by event date; each booking listed once", async ({ page }) => {
    const rows = [
      booking("future-ok", { fromDate: iso(5), toDate: iso(5) }),
      booking("past-ok", { fromDate: iso(-20), toDate: iso(-20) }),
      booking("future-cancelled", { fromDate: iso(9), toDate: iso(9), status: "CANCELLED" }),
      booking("future-direct", { fromDate: iso(7), toDate: iso(7), directPayStatus: "CONFIRMED" }),
    ];
    await mockBookings(page, () => rows);
    await mockDirectPay(page, () => ({ asOrganiser: [], asOwner: [directPayItem("future-direct", { status: "CONFIRMED", directPayStatus: "CONFIRMED", payee: { name: "E2E Owner", venueName: "E2E G4a Hall", upiId: "e2e@upi", upiQrUrl: null } })] }));
    await open(page, "/dashboard/venue/bookings");

    const upcoming = page.locator('[data-afa-section-wrap="upcoming"]');
    const past = page.locator('[data-afa-section-wrap="past"]');
    await expect(upcoming.locator('h2[data-afa-section="upcoming"]')).toHaveText("Upcoming");
    await expect(past.locator('h2[data-afa-section="past"]')).toHaveText("Past");
    await expect(upcoming.locator("[data-afa-booking-row]")).toHaveCount(1);
    await expect(upcoming.locator('[data-afa-booking-row="future-ok"]')).toBeVisible();
    await expect(past.locator('[data-afa-booking-row="past-ok"]')).toBeVisible();
    await expect(past.locator('[data-afa-booking-row="future-cancelled"]')).toBeVisible();
    // The direct-pay booking shows only in its panel, not again as a row.
    await expect(page.locator('[data-afa-booking-row="future-direct"]')).toHaveCount(0);
    await expect(page.locator('[data-afa-direct-pay-booking="future-direct"]')).toHaveCount(1);
    await page.screenshot({ path: `test-results/g4a-043-upcoming-past-${test.info().project.name}.png`, fullPage: true });
  });

  test("[BUG-2612-040] no bookings yet: guide card with Share and Check rates, no ₹0 tiles", async ({ page }) => {
    await mockBookings(page, () => []);
    await mockDirectPay(page, () => ({ asOrganiser: [], asOwner: [] }));
    await page.route("**/api/venues/my-venues", (route) => route.fulfill({ json: [{ id: "e2e-g4a-venue", name: "E2E G4a Hall" }] }));
    await open(page, "/dashboard/venue/bookings");

    const empty = page.locator("[data-afa-bookings-empty]");
    await expect(empty).toBeVisible();
    await expect(empty).toContainText("No booking requests yet");
    await expect(empty).toContainText("Organisers find your venue and send a request; you'll get a notification.");
    await expect(empty.locator("[data-afa-empty-share]")).toHaveText("Share venue link");
    await expect(empty.locator("[data-afa-empty-edit]")).toHaveText("Check rates & photos");
    await expect(empty.locator("[data-afa-empty-edit]")).toHaveAttribute("href", /^\/dashboard\/venue\/e2e-g4a-venue\/edit\/?$/);
    await expect(page.locator("[data-afa-stat]")).toHaveCount(0);
    await page.screenshot({ path: `test-results/g4a-040-empty-${test.info().project.name}.png`, fullPage: true });
  });

  test("[BUG-2612-038] Bookings badge counts only owner actions and clears after Confirm payment received", async ({ page }) => {
    let paid = false;
    const marked = () => (paid ? { status: "CONFIRMED", directPayStatus: "CONFIRMED" } : { status: "PENDING", directPayStatus: "PAID_MARKED" });
    await mockBookings(page, () => [
      booking("dp-marked", { ...marked(), expiresAt: iso(2) }),
      // Accepted, waiting for the organiser to pay: not the owner's action.
      booking("dp-awaiting", { status: "PENDING", directPayStatus: "AWAITING_PAYMENT", expiresAt: iso(2) }),
    ]);
    await mockDirectPay(page, () => ({ asOrganiser: [], asOwner: [directPayItem("dp-marked", marked())] }));
    let posted: unknown = null;
    await page.route("**/api/venue-bookings/dp-marked/direct-pay", async (route) => {
      posted = route.request().postDataJSON();
      paid = true;
      await route.fulfill({ json: { ok: true } });
    });
    await open(page, "/dashboard/venue/bookings");

    const badge = page.locator('[data-afa-sidebar-badge="/dashboard/venue/bookings"]');
    await expect(badge).toHaveText("1");
    await page.locator('[data-afa-direct-pay-booking="dp-marked"]').getByRole("button", { name: "Confirm payment received" }).click();
    await expect.poll(() => posted).toEqual(expect.objectContaining({ action: "confirmReceived" }));
    await expect(badge).toHaveCount(0);
  });

  test("[BUG-2612-036] owner: cash booking marked paid says 'Marked paid in cash', no UTR lines, no Expires", async ({ page }) => {
    await mockBookings(page, () => []);
    await mockDirectPay(page, () => ({ asOrganiser: [], asOwner: [directPayItem("dp-cash", {})] }));
    await open(page, "/dashboard/venue/bookings");

    const card = page.locator('[data-afa-direct-pay-booking="dp-cash"]');
    await expect(card.locator('[data-afa-direct-pay-chip="paymentMarked"]')).toBeVisible();
    await expect(card.locator("[data-afa-payee-cash-paid]")).toHaveText("Marked paid in cash — confirm once you have the money in hand.");
    await expect(card.locator("[data-afa-payee-no-utr]")).toHaveCount(0);
    await expect(card.locator("[data-afa-payee-check-help]")).toHaveCount(0);
    await expect(card).not.toContainText("by UPI or cash");
    await expect(card.locator("[data-afa-direct-pay-expires]")).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/g4a-036-owner-cash-${test.info().project.name}.png` });
  });

  test("[BUG-2612-046] My Venues card shows the rate once: ₹2,000/hr, no 'Hourly' twice", async ({ page }) => {
    const base = { address: "1 Test Road", city: "Pune", country: "India", capacity: 80, isApproved: true, createdAt: iso(-30), seatMap: null, zonePrices: [] };
    await page.route("**/api/venues/my-venues", (route) =>
      route.fulfill({
        json: [
          { ...base, id: "e2e-hourly", name: "E2E Rate Hall", seatingMode: "GENERAL", rateType: "HOURLY", hourlyRate: 2000, dailyRate: null },
          { ...base, id: "e2e-flex", name: "E2E Flexible Hall", seatingMode: "GENERAL", rateType: "FLEXIBLE", hourlyRate: null, dailyRate: null },
        ],
      }),
    );
    await open(page, "/dashboard/venue");

    const hourly = page.locator('[data-afa-venue-card="e2e-hourly"]');
    await expect(hourly.locator("[data-afa-venue-rate-tile]")).toHaveText("₹2,000/hr");
    await expect(hourly.locator("[data-afa-venue-rate-line]")).toHaveCount(0);
    expect((await hourly.innerText()).match(/Hourly/gi) ?? []).toHaveLength(0);

    const flex = page.locator('[data-afa-venue-card="e2e-flex"]');
    await expect(flex.locator("[data-afa-venue-rate-tile]")).toHaveText("Flexible");
    await expect(flex.locator("[data-afa-venue-rate-line]")).toHaveText("Rate on request");
    await hourly.screenshot({ path: `test-results/g4a-046-card-${test.info().project.name}.png` });
  });
});

test.describe("organiser", () => {
  test.use({ storageState: authFile("omkar") });
  test.beforeEach(async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
  });

  test("[BUG-2612-036] organiser: cash-only venue shows one 'I've paid in cash' button with a confirm, no UTR field", async ({ page }) => {
    const cash = directPayItem("dp-org-cash", { directPayStatus: "AWAITING_PAYMENT", paidMarkedAt: null });
    const upi = directPayItem("dp-org-upi", {
      directPayStatus: "AWAITING_PAYMENT",
      paidMarkedAt: null,
      venue: { name: "E2E UPI Stage", city: "Pune" },
      payee: { name: "E2E Owner", venueName: "E2E UPI Stage", upiId: "e2e@upi", upiQrUrl: null },
    });
    await mockDirectPay(page, () => ({ asOrganiser: [cash, upi], asOwner: [] }));
    // The page's own Flexible-request list: none (only the direct-pay cards matter here).
    await page.route(/\/api\/venue-booking-requests\/?(\?.*)?$/, (route) =>
      route.request().method() === "GET" ? route.fulfill({ json: [] }) : route.continue(),
    );
    let posted: unknown = null;
    await page.route("**/api/venue-bookings/dp-org-cash/direct-pay", async (route) => {
      posted = route.request().postDataJSON();
      await route.fulfill({ json: { ok: true } });
    });
    await open(page, "/dashboard/venue-requests");

    const card = page.locator('[data-afa-direct-pay-booking="dp-org-cash"]');
    await expect(card.locator("[data-afa-payee-cash-only]")).toBeVisible();
    await expect(card.locator("[data-afa-direct-pay-disclosure]")).toHaveText("Pay E2E Cash Stage in cash, in person. AFA doesn't collect this money.");
    await expect(card.locator("[data-afa-utr-field]")).toHaveCount(0);
    await expect(card).not.toContainText("UTR");
    await expect(card.locator("[data-afa-direct-pay-expires]")).toHaveCount(1);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/g4a-036-organiser-cash-${test.info().project.name}.png` });

    // Venue WITH UPI: unchanged.
    const upiCard = page.locator('[data-afa-direct-pay-booking="dp-org-upi"]');
    await expect(upiCard.locator("[data-afa-utr-field]")).toHaveCount(1);
    await expect(upiCard.locator("[data-afa-direct-pay-disclosure]")).toHaveText(/directly by UPI or cash/);
    await expect(upiCard.locator("[data-afa-paid-cash-btn]")).toHaveCount(0);

    await card.locator("[data-afa-paid-cash-btn]").click();
    const dialog = page.locator("[data-afa-confirm-dialog]");
    await expect(dialog).toContainText("Mark as paid in cash?");
    await expect(dialog).toContainText("₹7,500");
    await expect(dialog.locator("[data-afa-confirm-ok]")).toHaveText("I've paid in cash");
    await dialog.locator("[data-afa-confirm-ok]").click();
    await expect.poll(() => posted).toEqual(expect.objectContaining({ action: "markPaid" }));
  });
});
