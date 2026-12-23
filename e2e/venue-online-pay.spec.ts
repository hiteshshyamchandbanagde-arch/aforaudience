import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { serverFlags } from "./helpers/flags";
import type { Page } from "@playwright/test";

/**
 * R3 / GEN-2612-024 (22 Dec 2026) - venue bookings "Pay online" into the
 * venue owner's connected Razorpay account, behind FLAG_RAZORPAY_CONNECT
 * (OFF on previews). Who-can-pay, amount, webhook mapping and the refund
 * table are covered by scripts/venue-online-pay.test.ts (no Razorpay call
 * from CI). This spec:
 *   - flag OFF (the real preview; the venue-owner status/settings test
 *     follows the target's real flag via helpers/flags.ts and asserts the
 *     Connect card when ON): pay-online + confirm are 404, the venue
 *     owner status reads { enabled: false }, the real direct-pay list offers
 *     no payOnline, the venue settings page shows no Connect card, and an
 *     accepted venue booking card is unchanged (I've paid, no Pay online);
 *   - the client states with the list / status answered by page.route:
 *     payOnline set -> "Pay online ₹7,500" next to the direct option;
 *     paid online -> green Confirmed chip + "Paid online · ₹7,500";
 *     venue owner status enabled -> the Connect Razorpay card (role venue).
 *
 * T8: writes no data. Every POST here is refused (404) before any read;
 * the lists the pages render are mocked. Persona state is never touched.
 * At 390 and 1440.
 */

// next.config has trailingSlash: true - direct API requests end in "/".
const BOOKING_ID = "e2e-r3-venue-online-vb";

function item(over: Record<string, unknown> = {}) {
  return {
    id: BOOKING_ID,
    status: "PENDING",
    amount: 7500,
    fromDate: "2027-01-23T00:00:00.000Z",
    directPayStatus: "AWAITING_PAYMENT",
    payerReference: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    venue: { name: "E2E R3 Blue Room", city: "Pune" },
    organiser: { orgName: "E2E R3 Org" },
    payee: { name: "E2E R3 Owner", venueName: "E2E R3 Blue Room", upiId: "e2e-r3@upi", upiQrUrl: null },
    ...over,
  };
}

async function mockRequestsPage(page: Page, asOrganiser: unknown[]) {
  await page.route("**/api/venue-booking-requests", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/venue-bookings/direct-pay", (route) => route.fulfill({ json: { asOrganiser, asOwner: [] } }));
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("organiser", () => {
  test.use({ storageState: authFile("omkar") });

  test("[R3] flag OFF: pay-online and its confirm are 404", async ({ request }) => {
    expect((await request.post(`/api/venue-bookings/${BOOKING_ID}/pay-online/`)).status()).toBe(404);
    expect(
      (
        await request.post(`/api/venue-bookings/${BOOKING_ID}/pay-online/confirm/`, {
          data: { razorpay_order_id: "order_x", razorpay_payment_id: "pay_x", razorpay_signature: "0".repeat(64) },
        })
      ).status()
    ).toBe(404);
  });

  test("[R3] flag OFF: the real direct-pay list offers no Pay online on any booking", async ({ request }) => {
    const res = await request.get("/api/venue-bookings/direct-pay/");
    expect(res.status()).toBe(200);
    const body = await res.json();
    for (const b of body.asOrganiser ?? []) {
      expect(b.payOnline ?? null).toBeNull();
      expect(b.paidOnline ?? false).toBe(false);
    }
  });

  test("[R3] flag OFF: accepted venue booking card unchanged - I've paid, no Pay online", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockRequestsPage(page, [item({ payOnline: null, paidOnline: false })]);
    await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await expect(card).toBeVisible();
    await expect(card.locator("[data-afa-direct-pay-chip]")).toHaveAttribute("data-afa-direct-pay-chip", "awaitingPayment");
    await expect(card.getByRole("button", { name: "I've paid", exact: true })).toBeVisible();
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
    await expect(card.getByText(/Pay online/)).toHaveCount(0);
    await expect(card.locator("[data-afa-paid-online]")).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/r3-venue-card-flag-off-${vp}.png` });
  });

  test("[R3] payOnline set (owner connected): Pay online ₹7,500 next to the direct option", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockRequestsPage(page, [item({ payOnline: { amountPaise: 750000 }, paidOnline: false })]);
    await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveText("Pay online ₹7,500");
    // The direct UPI option stays beside it.
    await expect(card.getByRole("button", { name: "I've paid", exact: true })).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/r3-venue-card-pay-online-${vp}.png` });
    // Not clicked: no order is created.
  });

  test("[R3] paid online: green Confirmed chip + Paid online line, no manual refund button", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockRequestsPage(page, [
      item({ status: "CONFIRMED", directPayStatus: "CONFIRMED", confirmedAt: "2026-12-22T10:00:00.000Z", paidOnline: true, onlineRefundStatus: null, payOnline: null }),
    ]);
    await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
    const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
    await expect(card.locator("[data-afa-direct-pay-chip]")).toHaveAttribute("data-afa-direct-pay-chip", "confirmed");
    await expect(card.locator("[data-afa-paid-online]")).toHaveText("Paid online · ₹7,500");
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
    await expect(card.locator("[data-afa-refund-received-btn]")).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/r3-venue-card-paid-online-${vp}.png` });
  });
});

test.describe("venue owner", () => {
  test.use({ storageState: authFile("vinayak") });

  // The target's real flag decides which state is asserted (previews: OFF;
  // QA since 22 Dec: ON). Each branch is a real assertion; never a skip.
  test("[R3] real flag: venue-owner status and settings Connect card follow RAZORPAY_CONNECT", async ({ page, request, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    const { razorpayConnect } = await serverFlags(request);
    const status = await request.get("/api/razorpay/oauth/status/?as=venue");
    expect(status.status()).toBe(200);
    await gotoDashboard(page, "/dashboard/venue/edit");
    await expect(page.locator("[data-afa-upi-setting]")).toBeVisible();
    if (!razorpayConnect) {
      expect(await status.json()).toEqual({ enabled: false });
      await expect(page.locator("[data-afa-venue-rzp-connect]")).toHaveCount(0);
      await expect(page.getByTestId("rzp-connect-card")).toHaveCount(0);
    } else {
      // ON: Vinayak's real venue-owner connection state (never changed here).
      const body = await status.json();
      expect(body.enabled).toBe(true);
      expect(["NOT_CONNECTED", "CONNECTED", "NEEDS_RECONNECT"]).toContain(body.status);
      const card = page.getByTestId("rzp-connect-card");
      await expect(card).toHaveAttribute("data-role", "venue");
      await expect(card).toHaveAttribute("data-state", /^(not-connected|connected|needs-reconnect)$/);
    }
    await page.screenshot({ path: `test-results/r3-venue-settings-real-${razorpayConnect ? "on" : "off"}-${vp}.png` });
  });

  test("[R3] status enabled (mocked), not connected: venue Connect Razorpay card with venue wording", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await page.route("**/api/razorpay/oauth/status**", (route) =>
      route.fulfill({ json: { enabled: true, status: "NOT_CONNECTED", accountId: null, mode: "test" } })
    );
    await gotoDashboard(page, "/dashboard/venue/edit");
    const card = page.getByTestId("rzp-connect-card");
    await expect(card).toHaveAttribute("data-role", "venue");
    await expect(card).toHaveAttribute("data-state", "not-connected");
    await expect(card).toContainText("Organisers can pay venue hire online");
    await expect(card.getByRole("button", { name: "Connect Razorpay" })).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/r3-venue-connect-card-${vp}.png` });
  });
});
