import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B4 D (23 Dec 2026) - an unpaid reserved ticket shows "Pay by <time>" (its
 * hold expiry, India time). A free reserved ticket has nothing to pay and
 * no line. As Atul at 390 and 1440; /api/bookings/my is a route mock
 * (nothing written).
 */

test.use({ storageState: authFile("atul") });

const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
// 2030-03-14 13:30 UTC = 14 Mar 2030, 7:00 pm IST.
const HOLD = "2030-03-14T13:30:00.000Z";

function pending(id: string, totalAmount: number) {
  return {
    id,
    seats: { General: 1 },
    seatLabels: [],
    tierNames: ["General"],
    totalAmount,
    bookingFeeAmount: totalAmount > 0 ? 20 : 0,
    status: "PENDING",
    expiresAt: HOLD,
    createdAt: new Date().toISOString(),
    cancelledAt: null,
    refundAmount: null,
    checkedInAt: null,
    paymentMethod: "ONLINE",
    attendance: "RESERVED",
    upiPaidMarkedAt: null,
    ticketCode: null,
    companionTags: [],
    refundInfo: null,
    event: { id: `evt-${id}`, title: `B4 D ${id}`, date: future, startTime: "19:00", endTime: "21:00", type: "OPEN_MIC", posterImage: null, organiser: { orgName: "E2E Org" }, venue: { name: "E2E Venue", city: "Pune" } },
  };
}

test("[B4 D] unpaid reserved ticket shows Pay by <time>; free one does not", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  const rows = [pending("e2e-b4d-paid", 520), pending("e2e-b4d-free", 0)];
  await page.route("**/api/bookings/my**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) }));
  await page.route("**/api/companions/mine**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await gotoDashboard(page, "/tickets");

  const payBy = page.locator("[data-afa-pay-by]");
  await expect(payBy).toHaveCount(1, { timeout: 20_000 });
  await expect(payBy).toHaveText(/^Pay by 14 Mar 2030, 7:00\s?[pP][mM]$/);
  await page.screenshot({ path: `test-results/b4d-tickets-pay-by-${vp}.png`, fullPage: true });
});
