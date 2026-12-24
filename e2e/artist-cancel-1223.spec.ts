import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * 23 Dec evening B2 - artist side of an event cancel, the online buy-in
 * refund rule shown on screen, and approval / withdrawal states.
 * The rules themselves are unit-tested (scripts/event-cancellation.test.ts,
 * artist-online-pay.test.ts, application-status.test.ts,
 * artist-gig-state.test.ts, approval-push.test.ts). This spec checks what
 * the artist SEES, with the lists answered by page.route:
 *   A3  payment card of a cancelled event: "Event cancelled", no Pay /
 *       I've paid / Cancel slot; the slot is not in Upcoming Performances.
 *   A4  the application reads "Cancelled - event cancelled", not Rejected.
 *   B   online buy-in: "Full refund if you cancel by <date>..." / "No refund
 *       if you cancel..." next to Pay (one 7-day rule, 24 Dec 2026); cash/UPI
 *       under "Other ways to pay" with no "AFA doesn't collect"; the Cancel
 *       slot popup says "No refund: ..." inside 7 days; a withdrawn paid-online slot
 *       says "No refund: withdrew less than 7 days before the show" and
 *       shows no refund chip.
 *   C2  Find gigs: approved + unpaid = "Approved. Pay ₹500 by ..." + Go to
 *       payment (no poster); withdrew = "You withdrew on ..." + Apply again.
 *
 * Not covered here (unit-tested only): the organiser side (cancel popup
 * artist refund line, application card "Approved, waiting for ₹X"), the
 * 409 on pay-online for a cancelled event (flag OFF on previews = 404 first)
 * and the Find gigs empty-home-city note.
 *
 * T8: writes no data. Every list is mocked or a real response with mocked
 * rows added; nothing is POSTed (the popup is dismissed with Keep slot,
 * Apply again is not clicked). At 390 and 1440.
 */

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();
const PERF = "e2e-b2-1223-perf";
const EVENT = "e2e-b2-1223-event";

function item(over: Record<string, unknown> = {}, event: Record<string, unknown> = {}) {
  return {
    id: PERF,
    compensationType: "BUY_IN",
    amount: 500,
    payer: "ARTIST",
    payee: "ORGANISER",
    directPayStatus: "AWAITING_PAYMENT",
    payerReference: null,
    paidMarkedAt: null,
    expiresAt: inDays(2),
    cancelledAt: null,
    confirmedAt: null,
    directRefundStatus: null,
    cancelledBy: null,
    refundReceivedAt: null,
    payOnline: null,
    paidOnline: false,
    onlineRefundStatus: null,
    event: { id: EVENT, title: "E2E B2 Open Mic", date: inDays(30), startTime: "19:00", status: "APPROVED", ...event },
    artistName: "E2E B2 Artist",
    orgName: "E2E B2 Org",
    payeeBlock: { name: "E2E B2 Org", upiId: "e2e-b2@upi", upiQrUrl: null },
    ...over,
  };
}

async function mockArtistList(page: Page, asArtist: unknown[]) {
  await page.route("**/api/performances/direct-pay**", (route) => route.fulfill({ json: { asArtist, asOrganiser: [] } }));
}

/** The real /api/artists/me with extra performances / applications added (GET only). */
async function addToProfile(page: Page, extra: { performances?: unknown[]; applications?: unknown[] }) {
  await page.route(/\/api\/artists\/me\/?(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    // The real profile (DB-backed) can be slow on a cold preview; this is a read.
    const res = await route.fetch({ timeout: 45_000 });
    if (!res.ok()) return route.fulfill({ response: res });
    const body = await res.json();
    await route.fulfill({
      response: res,
      json: {
        ...body,
        performances: [...(extra.performances ?? []), ...(body.performances ?? [])],
        applications: [...(extra.applications ?? []), ...(body.applications ?? [])],
      },
    });
  });
}

const eventRow = (over: Record<string, unknown> = {}) => ({
  id: EVENT,
  title: "E2E B2 Open Mic",
  date: inDays(10),
  startTime: "19:00",
  status: "APPROVED",
  venue: null,
  organiser: { orgName: "E2E B2 Org" },
  ...over,
});

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("artist", () => {
  test.use({ storageState: authFile("hrithik") });

  test("[B2-A3] payment card of a cancelled event: Event cancelled, no Pay / I've paid / Cancel slot", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockArtistList(page, [item({}, { status: "CANCELLED" })]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF}"]`);
    await expect(card).toBeVisible();
    await expect(card.locator("[data-afa-event-cancelled]")).toHaveText("Event cancelled");
    await expect(card.getByRole("button", { name: "I've paid", exact: true })).toHaveCount(0);
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
    await expect(card.locator("[data-afa-cancel-confirmed-btn]")).toHaveCount(0);
    await expect(card.locator("[data-afa-payee-block]")).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/b2-1223-event-cancelled-card-${vp}.png` });
  });

  test("[B2-A3][B2-A4] cancelled event: not in Upcoming Performances; application says Cancelled - event cancelled", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockArtistList(page, []);
    await addToProfile(page, {
      performances: [{ id: PERF, slot: 1, duration: 10, compensationType: "FREE", feeAmount: null, buyInAmount: null, cancelledAt: null, event: eventRow({ status: "CANCELLED" }), reviews: [] }],
      applications: [{ id: "e2e-b2-1223-app", message: "", status: "REJECTED", createdAt: inDays(-3), event: eventRow({ status: "CANCELLED" }) }],
    });
    await gotoDashboard(page, "/dashboard/artist");
    const app = page.locator('[data-afa-application="e2e-b2-1223-app"]');
    await expect(app).toBeVisible();
    await expect(app.locator("[data-afa-status]")).toHaveAttribute("data-afa-status", "EVENT_CANCELLED");
    await expect(app.locator("[data-afa-status]")).toHaveText(/Cancelled - event cancelled/i);
    // The only place the title could appear besides the application is Upcoming Performances.
    await expect(page.getByText("E2E B2 Open Mic")).toHaveCount(1);
    await app.scrollIntoViewIfNeeded();
    await app.screenshot({ path: `test-results/b2-1223-app-event-cancelled-${vp}.png` });
  });

  test("[B2-B] online buy-in 30 days out: Full refund if you cancel by <date>; cash/UPI under Other ways to pay", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockArtistList(page, [item({ payOnline: { amountPaise: 50000, kind: "BUY_IN" } })]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF}"]`);
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveText("Pay buy-in online ₹500");
    const terms = card.locator("[data-afa-online-withdraw-terms]");
    await expect(terms).toHaveAttribute("data-afa-online-withdraw-terms", "full");
    // One 7-day rule (24 Dec 2026, item 7) - changed expectation: was "Withdraw by <date> for a full refund. No refund after that."
    await expect(terms).toHaveText(/^Full refund if you cancel by .+\. After that, no refund\.$/);
    await expect(card.locator("[data-afa-other-ways-to-pay]")).toHaveText("Other ways to pay");
    await expect(card.locator("[data-afa-direct-pay-disclosure]")).toHaveCount(0);
    await expect(card.getByText("AFA doesn't collect this money")).toHaveCount(0);
    await expect(card.locator("[data-afa-payee-cash-only]")).toHaveCount(0);
    // The cash/UPI option is still there.
    await expect(card.getByRole("button", { name: "I've paid", exact: true })).toBeVisible();
    await expect(card.locator("[data-afa-direct-pay-refund-term]")).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/b2-1223-online-terms-full-${vp}.png` });
  });

  test("[B2-B] online buy-in 3 days out: No refund if you cancel", async ({ page }) => {
    await mockArtistList(page, [item({ payOnline: { amountPaise: 50000, kind: "BUY_IN" } }, { date: inDays(3) })]);
    await gotoDashboard(page, "/dashboard/artist");
    const terms = page.locator(`[data-afa-direct-pay-performance="${PERF}"] [data-afa-online-withdraw-terms]`);
    await expect(terms).toHaveAttribute("data-afa-online-withdraw-terms", "none");
    // One 7-day rule (item 7) - changed expectation: was "No refund if you withdraw: ...".
    await expect(terms).toHaveText("No refund if you cancel: the show is less than 7 days away.");
  });

  test("[B2-B] paid online, 3 days out: Cancel slot popup says No refund (dismissed)", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockArtistList(page, [
      item({ directPayStatus: "CONFIRMED", confirmedAt: inDays(-1), paidOnline: true, expiresAt: null }, { date: inDays(3) }),
    ]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF}"]`);
    // One 7-day rule (items 6, 7) - changed expectations: was "No refund if you withdraw: ..." and "Your ₹500 will not be refunded."
    await expect(card.locator("[data-afa-online-withdraw-terms]")).toHaveText("No refund if you cancel: the show is less than 7 days away.");
    await card.locator("[data-afa-cancel-confirmed-btn]").click();
    const outcome = page.locator('[data-afa-cancel-outcome="ONLINE_NONE"]');
    await expect(outcome).toHaveText("No refund: the show is less than 7 days away.");
    await expect(page.getByText(/15-day term|as you both agree/i)).toHaveCount(0);
    await page.screenshot({ path: `test-results/b2-1223-cancel-popup-no-refund-${vp}.png` });
    await page.getByRole("button", { name: "Keep slot" }).click();
    await expect(outcome).toHaveCount(0);
  });

  test("[B2-B] withdrawn paid-online slot: No refund line, no refund chip even if AS_AGREED was stored", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockArtistList(page, [
      item(
        { directPayStatus: "CANCELLED", cancelledAt: inDays(-1), cancelledBy: "ARTIST", directRefundStatus: "AS_AGREED", paidOnline: true, expiresAt: null },
        { date: inDays(3) }
      ),
    ]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF}"]`);
    await expect(card.locator("[data-afa-no-refund-withdrew]")).toHaveText("No refund: withdrew less than 7 days before the show");
    await expect(card.locator("[data-afa-refund-chip]")).toHaveCount(0);
    await expect(card.locator("[data-afa-refund-received-btn]")).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/b2-1223-withdrew-no-refund-${vp}.png` });
  });

  test("[B2-C1] the payment card has the #artist-payments anchor the approval push opens", async ({ page }) => {
    await mockArtistList(page, [item()]);
    await gotoDashboard(page, "/dashboard/artist");
    await expect(page.locator("section#artist-payments[data-afa-performance-direct-pay]")).toHaveCount(1);
  });
});

test.describe("artist Find gigs", () => {
  test.use({ storageState: authFile("hrithik") });

  const gig = {
    id: EVENT,
    title: "E2E B2 Gig",
    description: "",
    type: "COMEDY",
    date: inDays(10),
    startTime: "19:00",
    isFree: true,
    ticketPrice: null,
    ticketTiers: [],
    defaultCompensationType: "BUY_IN",
    defaultFeeAmount: null,
    defaultBuyInAmount: 500,
    maxPerformers: null,
    lineup: [],
    venue: { name: "E2E Hall", city: "Pune" },
  };

  async function mockGigs(page: Page) {
    await page.route("**/api/user/location**", (route) => route.fulfill({ json: { city: null } }));
    await page.route(/\/api\/events\/?(\?.*)?$/, (route) =>
      route.request().method() === "GET" ? route.fulfill({ json: [gig] }) : route.continue()
    );
  }

  test("[B2-C2] approved but unpaid: Approved. Pay ₹500 by <date> + Go to payment, no poster", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockGigs(page);
    await addToProfile(page, {
      applications: [{ id: "e2e-b2-1223-app", message: "", status: "APPROVED", createdAt: inDays(-1), event: eventRow({ title: "E2E B2 Gig" }) }],
      performances: [
        { id: PERF, slot: 1, duration: 10, compensationType: "BUY_IN", buyInAmount: 500, feeAmount: null, directPayStatus: "AWAITING_PAYMENT", expiresAt: inDays(2), cancelledAt: null, createdAt: inDays(-1), event: eventRow({ title: "E2E B2 Gig" }), reviews: [] },
      ],
    });
    await gotoDashboard(page, "/dashboard/artist/events");
    const card = page.locator(`[data-afa-browse-event="${EVENT}"]`);
    const state = card.locator("[data-afa-gig-approved-unpaid]");
    await expect(state).toContainText(/^Approved\. Pay ₹500 by .+/);
    await expect(state.locator("[data-afa-gig-go-pay]")).toHaveAttribute("href", /^\/dashboard\/artist\/?#artist-payments$/);
    await expect(card.getByText(/poster/i)).toHaveCount(0);
    await card.screenshot({ path: `test-results/b2-1223-gig-approved-unpaid-${vp}.png` });
  });

  test("[B2-C2] after withdrawing: You withdrew on <date> + Apply again (not clicked)", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockGigs(page);
    await addToProfile(page, {
      applications: [{ id: "e2e-b2-1223-app", message: "", status: "APPROVED", createdAt: inDays(-3), event: eventRow({ title: "E2E B2 Gig" }) }],
      performances: [
        { id: PERF, slot: 1, duration: 10, compensationType: "BUY_IN", buyInAmount: 500, feeAmount: null, directPayStatus: "CANCELLED", cancelledBy: "ARTIST", cancelledAt: inDays(-1), createdAt: inDays(-3), event: eventRow({ title: "E2E B2 Gig" }), reviews: [] },
      ],
    });
    await gotoDashboard(page, "/dashboard/artist/events");
    const card = page.locator(`[data-afa-browse-event="${EVENT}"]`);
    await expect(card.locator("[data-afa-gig-withdrew]")).toHaveText(/^You withdrew on .+/);
    await expect(card.locator('[data-afa-apply="apply"]')).toHaveText("Apply again");
    await card.screenshot({ path: `test-results/b2-1223-gig-withdrew-${vp}.png` });
  });
});
