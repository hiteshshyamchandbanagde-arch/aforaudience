import type { Page } from "@playwright/test";
import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B5 (23 Dec 2026) - "How will artists pay the buy-in?".
 *
 * Organiser (Omkar), Create Event: the question shows only for Buy-in;
 * Online is the default with Razorpay connected; without a connection
 * Online is disabled with a link to connect. Artist (Hrithik), Overview:
 * ONLINE shows only the online payment, EITHER keeps cash/UPI under "Other
 * ways to pay", AT_VENUE shows "Pay ₹X to the organiser at the venue."
 * Every response is mocked with page.route (the spec owns its data, T8);
 * nothing is saved. Runs at 390 and 1440.
 */

async function mockConnection(page: Page, connected: boolean) {
  await page.route("**/api/razorpay/oauth/status**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(connected ? { enabled: true, status: "CONNECTED", accountId: "acc_spec", mode: "test" } : { enabled: true, status: "NOT_CONNECTED", accountId: null, mode: "test" }) }),
  );
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("[B5] Create Event: how artists pay the buy-in", () => {
  test.use({ storageState: authFile("omkar") });

  test("only for Buy-in; Online is the default when Razorpay is connected", async ({ page }) => {
    await mockConnection(page, true);
    await gotoDashboard(page, "/dashboard/organiser/events/create/");
    await expect(page.locator('[data-afa-comp-option="BUY_IN"]')).toBeVisible();
    await expect(page.locator("[data-afa-artist-pay-mode]")).toHaveCount(0);
    await page.locator('[data-afa-comp-option="BUY_IN"]').click();
    const picker = page.locator("[data-afa-artist-pay-mode]");
    await expect(picker).toBeVisible();
    await expect(picker).toContainText("How will artists pay the buy-in?");
    await expect(page.getByTestId("artist-pay-mode-online")).toBeEnabled();
    await expect(page.getByTestId("artist-pay-mode-online")).toBeChecked();
    await page.getByTestId("artist-pay-mode-either").check();
    await expect(page.getByTestId("artist-pay-mode-either")).toBeChecked();
    await page.locator('[data-afa-comp-option="FREE"]').click();
    await expect(page.locator("[data-afa-artist-pay-mode]")).toHaveCount(0);
  });

  test("without a connection Online is disabled with a link to connect; At the venue is the default", async ({ page }) => {
    await mockConnection(page, false);
    await gotoDashboard(page, "/dashboard/organiser/events/create/");
    await expect(page.locator('[data-afa-comp-option="BUY_IN"]')).toBeVisible();
    await page.locator('[data-afa-comp-option="BUY_IN"]').click();
    await expect(page.getByTestId("artist-pay-mode-online")).toBeDisabled();
    await expect(page.getByTestId("artist-pay-mode-at-venue")).toBeChecked();
    const note = page.getByTestId("artist-pay-mode-needs-connect");
    await expect(note.getByRole("link")).toHaveAttribute("href", /\/dashboard\/organiser\/payouts/);
  });
});

const ITEM = {
  compensationType: "BUY_IN",
  amount: 500,
  payer: "ARTIST",
  payee: "ORGANISER",
  directPayStatus: "AWAITING_PAYMENT",
  payerReference: null,
  paidMarkedAt: null,
  cancelledAt: null,
  confirmedAt: null,
  directRefundStatus: null,
  cancelledBy: null,
  refundReceivedAt: null,
  payOnline: { amountPaise: 50000, kind: "BUY_IN" },
  paidOnline: false,
  onlineRefundStatus: null,
  artistName: "Hrithik",
  orgName: "Spec Org",
  payeeBlock: { name: "Spec Org", upiId: "spec@upi", upiQrUrl: null },
};

function directPayBody() {
  const expiresAt = new Date(Date.now() + 40 * 60 * 60 * 1000).toISOString();
  const date = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
  const ev = (id: string, title: string) => ({ id, title, date, startTime: "19:00" });
  return {
    asArtist: [
      { ...ITEM, id: "specperf-online", expiresAt, artistPaymentMode: "ONLINE", event: ev("spec-ev-1", "Spec Online Night") },
      { ...ITEM, id: "specperf-either", expiresAt, artistPaymentMode: "EITHER", event: ev("spec-ev-2", "Spec Either Night") },
    ],
    asOrganiser: [],
    atVenue: [{ id: "specperf-venue", amount: 300, event: { id: "spec-ev-3", title: "Spec Venue Night", date }, orgName: "Spec Org" }],
  };
}

test.describe("[B5] Artist: paying the buy-in follows the event's choice", () => {
  test.use({ storageState: authFile("hrithik") });

  test("ONLINE online only; EITHER other ways to pay; AT_VENUE pay at the venue", async ({ page }) => {
    await page.route("**/api/performances/direct-pay**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(directPayBody()) }),
    );
    await gotoDashboard(page, "/dashboard/artist/");

    const online = page.locator('[data-afa-direct-pay-performance="specperf-online"]');
    await expect(online.locator("[data-afa-pay-online-btn]")).toBeVisible();
    await expect(online.locator("[data-afa-payee-block]")).toHaveCount(0);
    await expect(online.locator("[data-afa-other-ways-to-pay]")).toHaveCount(0);
    await expect(online.getByRole("button", { name: /paid/i })).toHaveCount(0);

    // EITHER: online first, then cash/UPI under "Other ways to pay" (the 23 Dec B2-B layout).
    const either = page.locator('[data-afa-direct-pay-performance="specperf-either"]');
    await expect(either.locator("[data-afa-pay-online-btn]")).toBeVisible();
    await expect(either.locator("[data-afa-other-ways-to-pay]")).toHaveText("Other ways to pay");
    await expect(either.locator("[data-afa-payee-block]")).toBeVisible();
    await expect(either.getByRole("button", { name: /paid/i })).toHaveCount(1);

    const venue = page.locator('[data-afa-buyin-at-venue="specperf-venue"]');
    await expect(venue.locator("[data-afa-pay-at-venue-line]")).toHaveText("Pay ₹300 to the organiser at the venue.");
    await expect(venue.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
  });
});
