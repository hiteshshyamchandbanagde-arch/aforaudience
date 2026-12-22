import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * S2 (22 Dec 2026) - venue "Pay online" Checkout prefill. The organiser's
 * email is always prefilled; the phone only when verified, as Razorpay
 * digits (E.164 without "+"). The builder's edge cases are in
 * scripts/razorpay-prefill.test.ts; this checks the real card passes it.
 *
 * Regression shape: on origin/qa the venue Pay online Checkout gets no
 * prefill at all, so this fails; on the branch it passes.
 *
 * T8: writes no data. The direct-pay list, the pay-online order and the
 * client session are answered by page.route; window.Razorpay is a stub that
 * records its options and never opens, so no order or payment exists.
 * At 390 and 1440.
 */
test.use({ storageState: authFile("omkar") });

const BOOKING_ID = "e2e-s2-prefill-vb";
const EMAIL = "omkar.organiser@aforaudience.qa";

function item() {
  return {
    id: BOOKING_ID,
    status: "PENDING",
    amount: 7500,
    fromDate: "2027-01-23T00:00:00.000Z",
    directPayStatus: "AWAITING_PAYMENT",
    payerReference: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    venue: { name: "E2E S2 Blue Room", city: "Pune" },
    organiser: { orgName: "E2E S2 Org" },
    payee: { name: "E2E S2 Owner", venueName: "E2E S2 Blue Room", upiId: "e2e-s2@upi", upiQrUrl: null },
    payOnline: { amountPaise: 750000 },
    paidOnline: false,
  };
}

async function setUp(page: Page, isMobile: boolean, user: { phone: string | null; isVerified: boolean }) {
  await useRuleViewport(page, isMobile);
  await page.addInitScript(() => {
    (window as unknown as { Razorpay: unknown }).Razorpay = function (this: unknown, opts: unknown) {
      (window as unknown as { __rzpOpts: unknown }).__rzpOpts = opts;
      return { open: () => {} };
    };
  });
  await page.route("**/api/auth/session**", async (route) => {
    const real = await route.fetch();
    const body = (await real.json().catch(() => ({}))) as { user?: Record<string, unknown> };
    await route.fulfill({ response: real, json: { ...body, user: { ...(body.user ?? {}), email: EMAIL, displayName: "Omkar", ...user } } });
  });
  await page.route("**/api/venue-booking-requests", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/venue-bookings/direct-pay", (route) => route.fulfill({ json: { asOrganiser: [item()], asOwner: [] } }));
  await page.route(`**/api/venue-bookings/${BOOKING_ID}/pay-online**`, (route) =>
    route.fulfill({ json: { keyId: "rzp_test_e2e", orderId: "order_e2e_s2", amount: 750000, currency: "INR" } })
  );
}

async function clickPayOnline(page: Page) {
  await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
  const card = page.locator(`[data-afa-direct-pay-booking="${BOOKING_ID}"]`);
  await expect(card.locator("[data-afa-pay-online-btn]")).toHaveText("Pay online ₹7,500");
  await card.locator("[data-afa-pay-online-btn]").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __rzpOpts?: unknown }).__rzpOpts ?? null)).not.toBeNull();
  return page.evaluate(() => (window as unknown as { __rzpOpts: { prefill?: Record<string, string>; order_id: string } }).__rzpOpts);
}

test("[S2] venue Pay online: verified phone -> contact (digits, no +) and email prefilled", async ({ page, isMobile }) => {
  await setUp(page, isMobile, { phone: "+919800000001", isVerified: true });
  const opts = await clickPayOnline(page);
  expect(opts.order_id).toBe("order_e2e_s2");
  expect(opts.prefill?.email).toBe(EMAIL);
  expect(opts.prefill?.contact).toBe("919800000001");
});

test("[S2] venue Pay online: unverified phone is never sent, email still prefilled", async ({ page, isMobile }) => {
  await setUp(page, isMobile, { phone: "+919800000001", isVerified: false });
  const opts = await clickPayOnline(page);
  expect(opts.prefill?.email).toBe(EMAIL);
  expect(opts.prefill?.contact).toBeUndefined();
});
