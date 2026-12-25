import type { Page, Route } from "@playwright/test";
import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { expectIsolatedShot } from "./helpers/isolated-shot";
import { computeRefund, eventStartInstant } from "../src/lib/refund-policy";

/**
 * One 7-day refund rule (owner, 24 Dec 2026, src/lib/refund-rule.ts):
 * the one who RECEIVED the money cancels -> full; the one who PAID cancels
 * 7+ India calendar days before the show -> full, under 7 -> none.
 *
 * What a person SEES before tapping, at 8, 7 and 6 days:
 *   - My Tickets cancel sheet (ticket holder = payer): full at 8 and 7
 *     ("7 or more days before the show"), "No refund" at 6. The refund
 *     preview is the real computeRefund for that date.
 *   - Venue booking cancel popup, organiser side (payer, cash/UPI): "₹X comes
 *     back in full. Due back by ..." at 8 and 7, "No refund" at 6; owner side
 *     (receiver): full at 6 too.
 *   - Artist card Cancel slot (buy-in, artist = payer): same. The organiser
 *     side (receiver, full at 6) is unit-tested (performance-direct-pay-refund).
 *   - Pay lines: venue Pay online, artist Pay online and ticket checkout say
 *     "Full refund if you cancel by <day>. After that, no refund." or, inside
 *     7 days, "No refund if you cancel: the show is less than 7 days away."
 *   - One picture of the ticket sheet at 390 (expectIsolatedShot).
 *
 * T8: writes no data. Every list and preview is answered by page.route; the
 * popups are dismissed (Keep ...), nothing is POSTed or PATCHed. QA has the
 * Razorpay and UPI flags ON: the online Pay buttons come from the mocked
 * lists (payOnline set), so no flag is read here.
 */

const DAY = 86_400_000;
// Exactly n x 24 h from now = exactly n India calendar days, at any clock time.
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();
const PAY_FULL = /^Full refund if you cancel by .+\. After that, no refund\.$/;
const PAY_NONE = "No refund if you cancel: the show is less than 7 days away.";
const POPUP_NONE = "No refund: the show is less than 7 days away.";

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

// ---------------------------------------------------------------------------
// Tickets (Atul)
// ---------------------------------------------------------------------------
test.describe("tickets", () => {
  test.use({ storageState: authFile("atul") });

  const TICKET = (n: number) => `e2e-refund7-ticket-${n}`;

  function booking(n: number) {
    return {
      id: TICKET(n),
      seats: { General: 1 },
      tierNames: ["General"],
      totalAmount: 520,
      subtotalAmount: 500,
      bookingFeeAmount: 20,
      status: "CONFIRMED",
      paymentMethod: "ONLINE",
      expiresAt: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      cancelledAt: null,
      refundAmount: null,
      checkedInAt: null,
      ticketCode: `AFA-RF${n}-TEST`,
      companionTags: [],
      event: { id: `${TICKET(n)}-event`, title: `Refund7 Show ${n} days`, date: inDays(n), startTime: "19:00", type: "COMEDY", posterImage: null, venue: { name: "Test Hall", city: "Pune" } },
    };
  }

  async function mockTickets(page: Page, days: number[]) {
    const writes: string[] = [];
    const list = days.map(booking);
    await page.route(/\/api\/bookings\/my\/?$/, (route) => route.fulfill({ json: list }));
    await page.route(/\/api\/companions\/mine/, (route) => route.fulfill({ json: { tags: [] } }));
    await page.route(/\/api\/bookings\/(e2e-refund7-ticket-[^/?]+)\/?$/, (route: Route) => {
      const id = route.request().url().match(/\/api\/bookings\/(e2e-refund7-ticket-[^/?]+)/)![1];
      if (route.request().method() !== "GET") {
        writes.push(id);
        return route.abort();
      }
      const b = list.find((x) => x.id === id)!;
      // The same function the server uses for the preview and the refund.
      const refundPreview = computeRefund(b, eventStartInstant(b.event.date, b.event.startTime), new Date());
      return route.fulfill({ json: { booking: { ...b, refundPreview } } });
    });
    return writes;
  }

  function card(page: Page, n: number) {
    return page.locator(".afa-tickets-grid > div").filter({ hasText: `Refund7 Show ${n} days` });
  }

  for (const n of [8, 7, 6]) {
    test(`[refund-7] My Tickets cancel sheet at ${n} days`, async ({ page, isMobile }) => {
      const writes = await mockTickets(page, [n]);
      await page.goto("/tickets/");
      const c = card(page, n);
      await expect(c).toBeVisible({ timeout: 45_000 });
      await c.getByRole("button", { name: "Cancel ticket" }).click();
      const sheet = page.getByRole("dialog", { name: "Cancel this ticket?" });
      await expect(sheet).toBeVisible();
      await expect(sheet.locator('[data-afa-refund-line="paid"]')).toContainText("₹520");
      const refund = sheet.locator('[data-afa-refund-line="refund"]');
      if (n >= 7) {
        await expect(refund).toContainText("₹500");
        await expect(refund).toContainText("7 or more days before the show");
        await expect(sheet.locator('[data-afa-refund-line="fee"]')).toHaveText("AforAudience fee ₹20, not refundable");
      } else {
        await expect(refund).toContainText("₹0");
        await expect(refund).toContainText("No refund: cancelled less than 7 days before the show");
      }
      await expect(sheet).not.toContainText("50%");
      await expect(sheet).not.toContainText("14+");
      // Part B item 3 - the sheet links the policy (new tab). The 390 picture
      // below was re-made for this link (the only change in it).
      await expectPolicyLink(sheet);
      if (n === 8 && isMobile) await expectIsolatedShot(sheet, "refund7-ticket-sheet-8-days-390.png", { maxDiffPixelRatio: 0.02 });
      await sheet.getByRole("button", { name: "Keep ticket" }).click();
      expect(writes).toEqual([]);
    });
  }

  for (const n of [8, 6]) {
    test(`[refund-7] checkout pay line at ${n} days`, async ({ page }) => {
      const id = TICKET(n);
      const b = { ...booking(n), status: "PENDING", expiresAt: inDays(0.01), numberedSeats: [], event: { ...booking(n).event, endTime: "21:00", supporterCount: 0, artistName: null } };
      await page.route(new RegExp(`/api/bookings/${id}/?$`), (route) =>
        route.request().method() === "GET"
          ? route.fulfill({ json: { booking: b, payment: { razorpayOrderId: "order_e2e_refund7", amount: 52000, currency: "INR", status: "CREATED", keyId: "rzp_test_e2e" } } })
          : route.abort()
      );
      // Pay is never tapped: the Razorpay script may load, no order is used.
      await page.route(/checkout\.razorpay\.com/, (route) => route.abort());
      await page.goto(`/checkout/${id}/`);
      const line = page.locator("[data-afa-pay-refund-line]");
      await expect(line).toBeVisible({ timeout: 45_000 });
      if (n >= 7) {
        await expect(line).toHaveAttribute("data-afa-pay-refund-line", "full");
        await expect(line).toHaveText(PAY_FULL);
      } else {
        await expect(line).toHaveAttribute("data-afa-pay-refund-line", "none");
        await expect(line).toHaveText(PAY_NONE);
      }
      // Part B item 3 - the pay line links the policy in a new tab.
      await expectPolicyLink(page.locator("main"));
    });
  }
});

// ---------------------------------------------------------------------------
// Venue bookings (Omkar = organiser, Vinayak = owner)
// ---------------------------------------------------------------------------
const VB = "e2e-refund7-vb";
function venueItem(days: number, over: Record<string, unknown> = {}) {
  return {
    id: VB,
    status: "CONFIRMED",
    amount: 4500,
    fromDate: inDays(days),
    directPayStatus: "CONFIRMED",
    payerReference: null,
    paidMarkedAt: inDays(-2),
    confirmedAt: inDays(-1),
    expiresAt: null,
    venue: { name: "E2E Refund7 Hall", city: "Pune" },
    organiser: { orgName: "E2E Refund7 Org" },
    payee: { name: "E2E Refund7 Owner", venueName: "E2E Refund7 Hall", upiId: "e2e-r7@upi", upiQrUrl: null },
    event: { title: "E2E Refund7 Night" },
    payOnline: null,
    paidOnline: false,
    slotTaken: false,
    onlineRefundStatus: null,
    ...over,
  };
}
async function mockVenue(page: Page, side: "asOrganiser" | "asOwner", list: unknown[]) {
  const posts: string[] = [];
  await page.route("**/api/venue-booking-requests", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/venue-bookings/direct-pay", (route) =>
    route.fulfill({ json: side === "asOrganiser" ? { asOrganiser: list, asOwner: [] } : { asOrganiser: [], asOwner: list } })
  );
  await page.route("**/api/venue-bookings/*/direct-pay", (route) => {
    posts.push(route.request().url());
    return route.abort();
  });
  return posts;
}

test.describe("venue organiser", () => {
  test.use({ storageState: authFile("omkar") });

  for (const n of [8, 7, 6]) {
    test(`[refund-7] organiser cancel popup at ${n} days (payer)`, async ({ page }) => {
      const posts = await mockVenue(page, "asOrganiser", [venueItem(n)]);
      await gotoDashboard(page, "/dashboard/venue-requests");
      const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
      // Cold dashboards can be slow (DB-backed shell); the card itself is mocked.
      await expect(card).toBeVisible({ timeout: 45_000 });
      await card.locator("[data-afa-cancel-confirmed-btn]").click();
      if (n >= 7) {
        const o = page.locator('[data-afa-cancel-outcome="DUE"]');
        await expect(o).toContainText(/^₹4,500 comes back in full\. Due back by .+/);
      } else {
        await expect(page.locator('[data-afa-cancel-outcome="NO_REFUND"]')).toHaveText(POPUP_NONE);
      }
      await expect(page.getByText(/as you both agree|day term/)).toHaveCount(0);
      await page.getByRole("button", { name: "Keep booking" }).click();
      expect(posts).toEqual([]);
    });
  }

  for (const n of [8, 6]) {
    test(`[refund-7] venue Pay online line at ${n} days`, async ({ page }) => {
      await mockVenue(page, "asOrganiser", [
        venueItem(n, { status: "PENDING", directPayStatus: "AWAITING_PAYMENT", paidMarkedAt: null, confirmedAt: null, expiresAt: inDays(2), payOnline: { amountPaise: 450000 } }),
      ]);
      await gotoDashboard(page, "/dashboard/venue-requests");
      const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
      // Cold dashboards can be slow (DB-backed shell); the card itself is mocked.
      await expect(card).toBeVisible({ timeout: 45_000 });
      await expect(card.locator("[data-afa-pay-online-btn]")).toBeVisible();
      const line = card.locator("[data-afa-pay-online-btn] ~ [data-afa-pay-refund-line]");
      await expect(line).toHaveAttribute("data-afa-pay-refund-line", n >= 7 ? "full" : "none");
      if (n >= 7) await expect(line).toHaveText(PAY_FULL);
      else await expect(line).toHaveText(PAY_NONE);
    });
  }
});

test.describe("venue owner", () => {
  test.use({ storageState: authFile("vinayak") });

  test("[refund-7] owner cancel popup at 6 days (receiver) is full", async ({ page }) => {
    const posts = await mockVenue(page, "asOwner", [venueItem(6)]);
    await gotoDashboard(page, "/dashboard/venue/bookings");
    const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
    // Cold dashboards can be slow (DB-backed shell); the card itself is mocked.
    await expect(card).toBeVisible({ timeout: 45_000 });
    await card.locator("[data-afa-cancel-confirmed-btn]").click();
    await expect(page.locator('[data-afa-cancel-outcome="DUE"]')).toContainText("₹4,500 comes back in full. Due back by ");
    await page.getByRole("button", { name: "Keep booking" }).click();
    expect(posts).toEqual([]);
  });

  test("[refund-7] a cancelled cash booking with no refund shows a clear No refund line", async ({ page }) => {
    await mockVenue(page, "asOwner", [
      venueItem(6, { status: "CANCELLED", directPayStatus: "CANCELLED", cancelledAt: inDays(-0.1), cancelledBy: "ORGANISER", directRefundStatus: null }),
    ]);
    await gotoDashboard(page, "/dashboard/venue/bookings");
    const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
    // Cold dashboards can be slow (DB-backed shell); the card itself is mocked.
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.locator("[data-afa-no-refund-rule]")).toHaveText("No refund: cancelled less than 7 days before the show");
    await expect(card.locator("[data-afa-refund-chip]")).toHaveCount(0);
  });

  test("[refund-7] a DUE booking shows its pay-back day", async ({ page }) => {
    await mockVenue(page, "asOwner", [
      venueItem(20, { status: "CANCELLED", directPayStatus: "CANCELLED", cancelledAt: inDays(-0.1), cancelledBy: "ORGANISER", directRefundStatus: "DUE" }),
    ]);
    await gotoDashboard(page, "/dashboard/venue/bookings");
    const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
    // Cold dashboards can be slow (DB-backed shell); the card itself is mocked.
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.locator("[data-afa-refund-due-by]")).toHaveText(/^Due back by .+$/);
  });
});

// ---------------------------------------------------------------------------
// Artist card (Hrithik = artist; Omkar = organiser)
// ---------------------------------------------------------------------------
const PERF = "e2e-refund7-perf";
function perfItem(days: number, over: Record<string, unknown> = {}) {
  return {
    id: PERF,
    compensationType: "BUY_IN",
    amount: 500,
    payer: "ARTIST",
    payee: "ORGANISER",
    directPayStatus: "CONFIRMED",
    payerReference: null,
    paidMarkedAt: inDays(-2),
    expiresAt: null,
    cancelledAt: null,
    confirmedAt: inDays(-1),
    directRefundStatus: null,
    cancelledBy: null,
    refundReceivedAt: null,
    payOnline: null,
    paidOnline: false,
    onlineRefundStatus: null,
    event: { id: "e2e-refund7-event", title: "E2E Refund7 Mic", date: inDays(days), startTime: "19:00", status: "APPROVED" },
    artistName: "E2E Refund7 Artist",
    orgName: "E2E Refund7 Org",
    payeeBlock: { name: "E2E Refund7 Org", upiId: "e2e-r7@upi", upiQrUrl: null },
    ...over,
  };
}
async function mockPerf(page: Page, side: "asArtist" | "asOrganiser", list: unknown[]) {
  const posts: string[] = [];
  await page.route("**/api/performances/direct-pay**", (route) =>
    route.fulfill({ json: side === "asArtist" ? { asArtist: list, asOrganiser: [] } : { asArtist: [], asOrganiser: list } })
  );
  await page.route("**/api/performances/*/direct-pay", (route) => {
    posts.push(route.request().url());
    return route.abort();
  });
  return posts;
}

test.describe("artist", () => {
  test.use({ storageState: authFile("hrithik") });

  for (const n of [8, 7, 6]) {
    test(`[refund-7] artist Cancel slot popup at ${n} days (buy-in payer)`, async ({ page }) => {
      const posts = await mockPerf(page, "asArtist", [perfItem(n)]);
      await gotoDashboard(page, "/dashboard/artist");
      const card = page.locator(`[data-afa-direct-pay-performance="${PERF}"]`);
      // Cold dashboards can be slow (DB-backed shell); the card itself is mocked.
      await expect(card).toBeVisible({ timeout: 45_000 });
      await card.locator("[data-afa-cancel-confirmed-btn]").click();
      if (n >= 7) await expect(page.locator('[data-afa-cancel-outcome="DUE"]')).toContainText(/^₹500 comes back in full\. Due back by .+/);
      else await expect(page.locator('[data-afa-cancel-outcome="NO_REFUND"]')).toHaveText(POPUP_NONE);
      await expect(page.getByText(/as you both agree|day term|agree with the artist/)).toHaveCount(0);
      await page.getByRole("button", { name: "Keep slot" }).click();
      expect(posts).toEqual([]);
    });
  }

  for (const n of [8, 6]) {
    test(`[refund-7] artist Pay buy-in online line at ${n} days`, async ({ page }) => {
      await mockPerf(page, "asArtist", [
        perfItem(n, { directPayStatus: "AWAITING_PAYMENT", paidMarkedAt: null, confirmedAt: null, expiresAt: inDays(2), payOnline: { amountPaise: 50000, kind: "BUY_IN" } }),
      ]);
      await gotoDashboard(page, "/dashboard/artist");
      const block = page.locator(`[data-afa-direct-pay-performance="${PERF}"] [data-afa-pay-online-block]`);
      await expect(block).toBeVisible({ timeout: 45_000 });
      const line = block.locator("[data-afa-pay-refund-line]");
      await expect(line).toHaveAttribute("data-afa-pay-refund-line", n >= 7 ? "full" : "none");
      if (n >= 7) await expect(line).toHaveText(PAY_FULL);
      else await expect(line).toHaveText(PAY_NONE);
    });
  }
});

// ---------------------------------------------------------------------------
// Part B item 0 - paid ONLINE, the payer cancelled under 7 days: no online
// refund was started, and both cards still say "No refund". Also when the
// whole event was cancelled, and for an online buy-in the artist withdrew
// late (organiser side; the artist side is in artist-cancel-1223.spec.ts).
// Mocked lists only, nothing written.
// ---------------------------------------------------------------------------
const NO_REFUND_LINE = "No refund: cancelled less than 7 days before the show";
const onlineLateCancel = (over: Record<string, unknown> = {}) =>
  venueItem(3, {
    status: "CANCELLED",
    directPayStatus: "CANCELLED",
    cancelledAt: inDays(-0.1),
    cancelledBy: "ORGANISER",
    directRefundStatus: null,
    paidOnline: true,
    onlineRefundStatus: null,
    ...over,
  });

for (const who of [
  { side: "asOrganiser" as const, persona: "omkar", path: "/dashboard/venue-requests" },
  { side: "asOwner" as const, persona: "vinayak", path: "/dashboard/venue/bookings" },
]) {
  test.describe(`venue paid online, late cancel (${who.persona})`, () => {
    test.use({ storageState: authFile(who.persona) });

    for (const wholeEvent of [false, true]) {
      test(`[refund-7] ${who.side}: paid online, organiser ${wholeEvent ? "cancelled the whole event" : "cancelled"} 3 days out -> No refund line`, async ({ page }) => {
        // Cancelling the whole event leaves the same row: cancelled by the organiser, nothing refunding online.
        await mockVenue(page, who.side, [onlineLateCancel(wholeEvent ? { event: { title: "E2E Refund7 Night (event cancelled)" } } : {})]);
        await gotoDashboard(page, who.path);
        const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
        // Cold dashboards can be slow (DB-backed shell); the card itself is mocked.
        await expect(card).toBeVisible({ timeout: 45_000 });
        await expect(card.locator("[data-afa-no-refund-rule]")).toHaveText(NO_REFUND_LINE);
        await expect(card.locator("[data-afa-online-refund-line]")).toHaveCount(0);
      });
    }

    test(`[refund-7] ${who.side}: paid online and refunding -> no No refund line`, async ({ page }) => {
      await mockVenue(page, who.side, [venueItem(20, { status: "CANCELLED", directPayStatus: "CANCELLED", cancelledAt: inDays(-0.1), cancelledBy: "ORGANISER", directRefundStatus: "DUE", paidOnline: true, onlineRefundStatus: "PENDING" })]);
      await gotoDashboard(page, who.path);
      const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
      await expect(card).toBeVisible({ timeout: 45_000 });
      await expect(card.locator("[data-afa-online-refund-line]")).toBeVisible();
      await expect(card.locator("[data-afa-no-refund-rule]")).toHaveCount(0);
    });
  });
}

test.describe("organiser lineup, online buy-in withdrawn late", () => {
  test.use({ storageState: authFile("omkar") });

  test("[refund-7] organiser card: artist withdrew an online buy-in 3 days out -> No refund line", async ({ page }) => {
    await mockPerf(page, "asOrganiser", [
      perfItem(3, { directPayStatus: "CANCELLED", cancelledAt: inDays(-0.1), cancelledBy: "ARTIST", paidOnline: true, onlineRefundStatus: null }),
    ]);
    await page.route("**/api/events/e2e-refund7-event/lineup", (route) =>
      route.fulfill({ json: { event: { id: "e2e-refund7-event", title: "E2E Refund7 Mic", startTime: "19:00", endTime: "21:00", maxPerformers: null }, lineup: [] } })
    );
    await gotoDashboard(page, "/dashboard/organiser/events/e2e-refund7-event/lineup");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF}"]`);
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card.locator("[data-afa-no-refund-withdrew]")).toHaveText("No refund: withdrew less than 7 days before the show");
    // One line, not two.
    await expect(card.locator("[data-afa-no-refund-rule]")).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// Part B item 3 - pay lines and cancel popups link to /refund-policy and the
// link opens in a new tab (target=_blank), so the popup / page is not lost.
// ---------------------------------------------------------------------------
async function expectPolicyLink(scope: import("@playwright/test").Locator) {
  const link = scope.locator("[data-afa-refund-policy-link]").first();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "/refund-policy/");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveText("Refund policy");
}

test.describe("refund policy links (organiser)", () => {
  test.use({ storageState: authFile("omkar") });

  test("[refund-7] venue cancel popup links the policy; opening it keeps the popup", async ({ page }) => {
    const posts = await mockVenue(page, "asOrganiser", [venueItem(8)]);
    await gotoDashboard(page, "/dashboard/venue-requests");
    const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
    await expect(card).toBeVisible({ timeout: 45_000 });
    await card.locator("[data-afa-cancel-confirmed-btn]").click();
    const dialog = page.getByRole("dialog");
    await expectPolicyLink(dialog);
    const [popup] = await Promise.all([page.context().waitForEvent("page"), dialog.locator("[data-afa-refund-policy-link]").click()]);
    await popup.waitForLoadState("domcontentloaded");
    expect(new URL(popup.url()).pathname).toBe("/refund-policy/");
    await popup.close();
    // The popup is still open on the first tab.
    await expect(page.locator('[data-afa-cancel-outcome="DUE"]')).toBeVisible();
    await page.getByRole("button", { name: "Keep booking" }).click();
    expect(posts).toEqual([]);
  });

  test("[refund-7] venue Pay online line links the policy", async ({ page }) => {
    await mockVenue(page, "asOrganiser", [
      venueItem(8, { status: "PENDING", directPayStatus: "AWAITING_PAYMENT", paidMarkedAt: null, confirmedAt: null, expiresAt: inDays(2), payOnline: { amountPaise: 450000 } }),
    ]);
    await gotoDashboard(page, "/dashboard/venue-requests");
    const card = page.locator(`[data-afa-direct-pay-booking="${VB}"]`);
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expectPolicyLink(card);
  });
});

test.describe("refund policy links (artist)", () => {
  test.use({ storageState: authFile("hrithik") });

  test("[refund-7] artist Cancel slot popup and pay line link the policy", async ({ page }) => {
    const posts = await mockPerf(page, "asArtist", [perfItem(8)]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF}"]`);
    await expect(card).toBeVisible({ timeout: 45_000 });
    await card.locator("[data-afa-cancel-confirmed-btn]").click();
    await expectPolicyLink(page.getByRole("dialog"));
    await page.getByRole("button", { name: "Keep slot" }).click();
    expect(posts).toEqual([]);
  });
});
