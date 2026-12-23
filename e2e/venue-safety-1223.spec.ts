import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * B1 venue safety (23 Dec 2026) - the venue booking cards, client side.
 * Server rules are self-tested: scripts/venue-slot.test.ts (overlap on real
 * start/end, past midnight, back-to-back; slot_conflict copy; card poll),
 * scripts/venue-lost.test.ts (isVenueLost, 409 message, pushes),
 * scripts/venue-turn-state.test.ts (owner-cancelled-confirmed stage) and
 * scripts/direct-pay-honesty.test.ts (online-paid cancel wording).
 *
 * This spec, with the direct-pay list answered by page.route:
 *   - a booking whose online payment is refunded for slot_conflict shows
 *     "Refund of ₹15,000 in progress — slot already booked" and never
 *     "Awaiting payment", "I've paid", "Pay online" or (owner) "Confirm
 *     payment received";
 *   - a waiting booking whose slot is taken offers no pay step;
 *   - after checkout success the card updates to its real state without a
 *     manual refresh (polls the list);
 *   - owner cancelled a confirmed booking: the organiser card says so, not
 *     "declined"; the event title comes first;
 *   - venue owner: the cancel popup of an ONLINE-paid booking says the
 *     refund comes from their Razorpay account, mentions tickets sold, and
 *     never "does not hold this money" / the 15-day term.
 *
 * T8: writes no data. Every POST is answered by page.route (or not sent:
 * the cancel popup is closed with "Keep booking"). At 390 and 1440.
 */

const BOOKING_ID = "e2e-b1-venue-safety-vb";

function item(over: Record<string, unknown> = {}) {
  return {
    id: BOOKING_ID,
    status: "PENDING",
    amount: 15000,
    fromDate: "2027-01-30T00:00:00.000Z",
    directPayStatus: "AWAITING_PAYMENT",
    payerReference: null,
    expiresAt: "2027-01-29T00:00:00.000Z",
    venue: { name: "E2E B1 Open Mic Hall", city: "Pune" },
    organiser: { orgName: "E2E B1 Org" },
    payee: { name: "E2E B1 Owner", venueName: "E2E B1 Open Mic Hall", upiId: "e2e-b1@upi", upiQrUrl: null },
    event: { title: "E2E B1 Farewell Show" },
    payOnline: null,
    paidOnline: false,
    slotTaken: false,
    onlineRefundStatus: null,
    ...over,
  };
}

async function mockList(page: Page, side: "asOrganiser" | "asOwner", list: () => unknown[]) {
  await page.route("**/api/venue-booking-requests", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/venue-bookings/direct-pay", (route) =>
    route.fulfill({ json: side === "asOrganiser" ? { asOrganiser: list(), asOwner: [] } : { asOrganiser: [], asOwner: list() } })
  );
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("organiser", () => {
  test.use({ storageState: authFile("omkar") });

  test("[B1] slot_conflict refund: refund line, never awaiting payment / I've paid / Pay online", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockList(page, "asOrganiser", () => [
      item({ paidOnline: true, onlineRefundStatus: "PENDING", onlineRefundReason: "slot_conflict", onlineRefundOwedPaise: 1_500_000, payOnline: { amountPaise: 1_500_000 } }),
    ]);
    await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await expect(card).toBeVisible();
    await expect(card.locator("[data-afa-refund-slot-conflict]")).toHaveText("Refund of ₹15,000 in progress — slot already booked");
    await expect(card.locator("[data-afa-direct-pay-chip]")).not.toHaveAttribute("data-afa-direct-pay-chip", "awaitingPayment");
    await expect(card.getByText("Accepted – awaiting payment")).toHaveCount(0);
    await expect(card.getByRole("button", { name: "I've paid", exact: true })).toHaveCount(0);
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
    await expect(card.getByText(/Pay online/)).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/b1-slot-conflict-refund-${vp}.png` });
  });

  test("[B1] slot taken by another confirmed booking: no pay step, slot-taken line, Cancel stays", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockList(page, "asOrganiser", () => [item({ slotTaken: true })]);
    await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await expect(card.locator("[data-afa-slot-taken]")).toHaveText("This slot is already booked. Payment is closed.");
    await expect(card.getByRole("button", { name: "I've paid", exact: true })).toHaveCount(0);
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
    await expect(card.locator("[data-afa-payee-upi]")).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Cancel booking", exact: true })).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/b1-slot-taken-${vp}.png` });
  });

  test("[B1] after checkout success the card updates to Confirmed without a manual refresh", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    let confirmed = false;
    await mockList(page, "asOrganiser", () => [
      confirmed
        ? item({ status: "CONFIRMED", directPayStatus: "CONFIRMED", confirmedAt: "2026-12-23T10:00:00.000Z", paidOnline: true })
        : item({ payOnline: { amountPaise: 1_500_000 } }),
    ]);
    // Razorpay Checkout stand-in: succeeds at once (no real payment).
    await page.addInitScript(() => {
      (window as unknown as { Razorpay: unknown }).Razorpay = class {
        opts: { handler: (r: Record<string, string>) => void };
        constructor(opts: { handler: (r: Record<string, string>) => void }) {
          this.opts = opts;
        }
        open() {
          setTimeout(() => this.opts.handler({ razorpay_order_id: "order_e2e_b1", razorpay_payment_id: "pay_e2e_b1", razorpay_signature: "0".repeat(64) }), 50);
        }
      };
    });
    await page.route("**/api/venue-bookings/*/pay-online", (route) =>
      route.fulfill({ json: { orderId: "order_e2e_b1", keyId: "rzp_test_e2e", amount: 1_500_000, currency: "INR" } })
    );
    // The server confirms a moment later (webhook-style): the first list
    // refetch still says awaiting, the poll picks up the confirmed state.
    await page.route("**/api/venue-bookings/*/pay-online/confirm", (route) => {
      setTimeout(() => {
        confirmed = true;
      }, 2500);
      return route.fulfill({ json: { ok: true, pending: true } });
    });
    await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await card.locator("[data-afa-pay-online-btn]").click();
    await expect(card.locator("[data-afa-direct-pay-chip]")).toHaveAttribute("data-afa-direct-pay-chip", "confirmed", { timeout: 15_000 });
    await expect(card.locator("[data-afa-paid-online]")).toHaveText("Paid online · ₹15,000");
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/b1-card-after-checkout-${vp}.png` });
  });

  test("[C] owner cancelled the confirmed booking: organiser card says so (not declined), event title first", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockList(page, "asOrganiser", () => [
      item({ status: "CANCELLED", directPayStatus: "CANCELLED", cancelledBy: "VENUE_OWNER", cancelledAt: "2026-12-23T09:00:00.000Z", confirmedAt: "2026-12-20T10:00:00.000Z", directRefundStatus: "DUE" }),
    ]);
    await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await expect(card.locator("[data-afa-booking-event-title]")).toContainText("E2E B1 Farewell Show");
    await expect(card.locator("[data-afa-owner-cancelled-confirmed]")).toHaveText("The venue owner cancelled this confirmed booking.");
    await expect(card.locator("[data-afa-venue-turn]")).toHaveAttribute("data-afa-venue-turn", "OWNER_CANCELLED");
    await expect(card.getByText(/declined the request/)).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/c-owner-cancelled-confirmed-${vp}.png` });
  });
});

test.describe("venue owner", () => {
  test.use({ storageState: authFile("vinayak") });

  test("[B1] slot_conflict refund: no Confirm payment received", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockList(page, "asOwner", () => [
      item({ directPayStatus: "PAID_MARKED", paidOnline: true, onlineRefundStatus: "PENDING", onlineRefundReason: "slot_conflict", onlineRefundOwedPaise: 1_500_000 }),
    ]);
    await gotoDashboard(page, `/dashboard/venue/bookings#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "Confirm payment received" })).toHaveCount(0);
    await expect(card.locator("[data-afa-refund-slot-conflict]")).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/b1-owner-slot-conflict-${vp}.png` });
  });

  test("[C] cancel popup of an online-paid booking: refund from your Razorpay account, tickets sold, no 15-day term", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    let posted = false;
    await page.route("**/api/venue-bookings/*/direct-pay", (route) => {
      posted = true;
      return route.abort();
    });
    await mockList(page, "asOwner", () => [
      item({ status: "CONFIRMED", directPayStatus: "CONFIRMED", confirmedAt: "2026-12-20T10:00:00.000Z", paidOnline: true, amount: 7000, ticketsSold: 12 }),
    ]);
    await gotoDashboard(page, `/dashboard/venue/bookings#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await expect(card.locator("[data-afa-booking-event-title]")).toContainText("E2E B1 Farewell Show");
    await card.locator("[data-afa-cancel-confirmed-btn]").click();
    const outcome = page.locator('[data-afa-cancel-outcome="ONLINE"]');
    await expect(outcome).toContainText("₹7,000 will be refunded to E2E B1 Org from your Razorpay account.");
    await expect(outcome.locator("[data-afa-cancel-tickets-sold]")).toHaveText("12 tickets are already sold for this event.");
    await expect(page.getByText(/does not hold this money/)).toHaveCount(0);
    await expect(page.getByText(/day term/)).toHaveCount(0);
    await page.screenshot({ path: `test-results/c-owner-cancel-online-popup-${vp}.png` });
    await page.getByRole("button", { name: "Keep booking" }).click();
    expect(posted).toBe(false);
  });
});
