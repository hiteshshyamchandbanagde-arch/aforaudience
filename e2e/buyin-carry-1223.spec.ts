import type { Page } from "@playwright/test";
import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B8 (23 Dec 2026) - a buy-in already paid online counts when the artist
 * comes back to the same show. Artist (Hrithik):
 *  - the payment card is titled "Performance fees";
 *  - a slot covered by the carried payment reads "Buy-in ₹99, paid 23 Dec";
 *  - a slot that still owes the difference shows Pay ₹50 with "Pay by
 *    <date, time>" right beside the button; with no organiser UPI ID it
 *    offers cash only (no UPI reference field);
 *  - Find gigs, after withdrawing from a show paid online: "You already
 *    paid ₹99 for this show..." and the online buy-in note.
 * Every response is mocked with page.route (the spec owns its data, T8);
 * nothing is saved. Runs at 390 and 1440 (project viewports).
 */

test.use({ storageState: authFile("hrithik") });

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

const PAID_AT = "2026-12-23T09:00:00.000Z";
const future = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

const base = {
  compensationType: "BUY_IN",
  payer: "ARTIST",
  payee: "ORGANISER",
  payerReference: null,
  paidMarkedAt: null,
  cancelledAt: null,
  directRefundStatus: null,
  cancelledBy: null,
  refundReceivedAt: null,
  paidOnline: false,
  onlineRefundStatus: null,
  artistName: "Hrithik",
  orgName: "E2E B8 Org",
  artistPaymentMode: "EITHER",
};

function directPayBody() {
  const ev = (id: string, title: string) => ({ id, title, date: future(20), startTime: "19:00" });
  return {
    asArtist: [
      {
        ...base, id: "b8-covered", amount: 99, directPayStatus: "CONFIRMED", confirmedAt: PAID_AT, expiresAt: null, payOnline: null,
        carriedPaise: 9900, carriedPaidAt: PAID_AT, dueAmount: 0,
        payeeBlock: { name: "E2E B8 Org", upiId: "e2e-b8@upi", upiQrUrl: null },
        event: ev("b8-ev-1", "E2E B8 Covered Night"),
      },
      {
        ...base, id: "b8-diff", amount: 149, directPayStatus: "AWAITING_PAYMENT", confirmedAt: null, expiresAt: future(2),
        payOnline: { amountPaise: 5000, kind: "BUY_IN" }, carriedPaise: 9900, carriedPaidAt: PAID_AT, dueAmount: 50,
        payeeBlock: { name: "E2E B8 Org", upiId: null, upiQrUrl: null },
        event: ev("b8-ev-2", "E2E B8 Difference Night"),
      },
    ],
    asOrganiser: [],
    atVenue: [],
  };
}

async function mockCards(page: Page) {
  await page.route("**/api/performances/direct-pay**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(directPayBody()) }),
  );
}

test("[B8] card: Performance fees, carried buy-in line, Pay by beside Pay, cash only without a UPI ID", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await mockCards(page);
  await gotoDashboard(page, "/dashboard/artist/");

  const section = page.getByRole("region", { name: "Performance fees" });
  await expect(section).toBeVisible();
  await expect(page.getByText("Performance fees · direct payment")).toHaveCount(0);

  const covered = page.locator('[data-afa-direct-pay-performance="b8-covered"]');
  await expect(covered.locator("[data-afa-carried-buyin]")).toHaveText("Buy-in ₹99, paid 23 Dec");
  await expect(covered.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
  await covered.scrollIntoViewIfNeeded();
  await covered.screenshot({ path: `test-results/b8-1223-covered-${vp}.png` });

  const diff = page.locator('[data-afa-direct-pay-performance="b8-diff"]');
  const block = diff.locator("[data-afa-pay-online-block]");
  await expect(block.locator("[data-afa-pay-online-btn]")).toHaveText("Pay buy-in online ₹50");
  await expect(block.locator("[data-afa-pay-by]")).toHaveText(/^Pay by .+/);
  // The old low "Expires <date>" line is gone when Pay online is offered.
  await expect(diff.getByText(/^Expires /)).toHaveCount(0);
  // No UPI ID: cash only, no UPI reference to fill in; "I've paid" stays for cash.
  await expect(diff.locator("[data-afa-payee-cash-only]")).toBeVisible();
  await expect(diff.locator("[data-afa-payee-upi]")).toHaveCount(0);
  await expect(diff.getByLabel(/reference/i)).toHaveCount(0);
  await expect(diff.getByRole("button", { name: "I've paid", exact: true })).toBeVisible();
  await expect(diff.locator("[data-afa-payee-amount]")).toHaveText("₹50");
  await diff.scrollIntoViewIfNeeded();
  await diff.screenshot({ path: `test-results/b8-1223-difference-${vp}.png` });
});

test("[B8] Find gigs: already paid for this show, and the online buy-in note", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  const event = {
    id: "b8-ev-gig", title: "E2E B8 Return Night", description: "Spec event", type: "OPEN_MIC", date: future(20), startTime: "19:00",
    isFree: true, ticketPrice: null, defaultCompensationType: "BUY_IN", defaultFeeAmount: null, defaultBuyInAmount: 99,
    maxPerformers: 10, plusOnesRequired: 0, artistPaymentMode: "ONLINE", lineup: [], venue: { name: "Spec Venue", city: "Pune" },
  };
  await page.route(/\/api\/events(\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([event]) }));
  await page.route("**/api/artists/me**", async (route) => {
    const res = await route.fetch();
    const me = res.ok() ? await res.json() : {};
    await route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        ...me,
        applications: [{ id: "b8-app", status: "APPROVED", event: { id: event.id } }],
        performances: [{
          id: "b8-old", createdAt: "2026-12-22T09:00:00.000Z", cancelledAt: "2026-12-24T09:00:00.000Z", cancelledBy: "ARTIST",
          compensationType: "BUY_IN", buyInAmount: 99, directPayStatus: "CANCELLED", onlinePaymentId: "pay_b8", onlineAmountPaise: 9900,
          onlinePaidAt: PAID_AT, onlineRefundStatus: null, onlineRefundOwedPaise: null, buyInCarriedFromId: null, event: { id: event.id },
        }],
      }),
    });
  });
  await gotoDashboard(page, "/dashboard/artist/events/");
  const notice = page.locator("[data-afa-gig-carry-credit]");
  await expect(notice).toHaveText("You already paid ₹99 for this show. If you're approved, it counts and you won't pay again.");
  await expect(page.locator("[data-afa-buyin-online-note]")).toHaveText("Pay online once you're approved.");
  await expect(page.getByText("not yet processed or confirmed by the platform")).toHaveCount(0);
  await notice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/b8-1223-find-gigs-${vp}.png` });
});
