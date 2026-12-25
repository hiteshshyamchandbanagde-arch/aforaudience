import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * BUG-2612-019 - venue Bookings is action-first (Hitesh, 20 Dec):
 * - "Needs your action (N)" (the pending list) sits above the revenue
 *   tiles and the calendar;
 * - a pending card reads date · start–end · duration × rate = amount;
 * - when the event sells more seats than the venue holds, a warning line;
 * - with no UPI ID, the primary button is "Accept as cash only", with a
 *   link to add UPI; with UPI, Confirm stays primary;
 * - on a phone the month calendar is collapsed to a one-line toggle.
 *
 * As Vinayak. Read-only: the browser's copy of /api/venues/my-bookings
 * gets one PENDING booking built from his real one (event 8:00 pm – 11:00 pm,
 * 100 seats; venue HOURLY ₹2,500, capacity 80), and the browser's copy
 * of /api/venue-owners/me says whether he has UPI. Nothing is clicked
 * that writes. At 390 and 1440. Part B (UTR proof) tests are at the bottom.
 */

test.use({ storageState: authFile("vinayak") });

const TITLE = "E2E action-first";

async function mockPending(page: Page, opts: { hasUpi: boolean }) {
  await page.route("**/api/venues/my-bookings**", async (route) => {
    // A request the page gave up on is disposed mid-fetch; let that one go.
    let res: Awaited<ReturnType<typeof route.fetch>>;
    let bookings: Record<string, unknown>[];
    try {
      res = await route.fetch();
      bookings = (await res.json()) as Record<string, unknown>[];
    } catch {
      return;
    }
    const template = bookings[0];
    expect(template, "Vinayak has a venue booking on QA to copy").toBeTruthy();
    await route.fulfill({
      response: res,
      json: [
        // Only the mocked one is pending, so the heading count is known.
        ...bookings.map((b) => (b.status === "PENDING" ? { ...b, status: "CANCELLED" } : b)),
        {
          ...template,
          id: "e2e-action-first",
          status: "PENDING",
          directPayStatus: null,
          amount: 7500,
          // The spec owns the saved hire snapshot (BUG-2612-047): the card
          // shows the snapshot, so never inherit the copied booking's own
          // (QA's newest is 18:30–23:00, 4.5 hr) — 20:00–23:00 saves 3 hr.
          agreedRateType: "HOURLY",
          durationHours: 3,
          snapshotHourlyRate: 2500,
          fromDate: "2026-12-27T00:00:00.000Z",
          toDate: "2026-12-27T00:00:00.000Z",
          venue: { ...(template.venue as object), capacity: 80, rateType: "HOURLY", hourlyRate: 2500, dailyRate: null, minDurationHours: null },
          event: { ...(template.event as object), title: TITLE, startTime: "20:00", endTime: "23:00", totalSeats: 100 },
        },
      ],
    });
  });
  await page.route("**/api/venue-owners/me", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await route.fulfill({
      json: { id: "e2e-owner", bio: null, upiId: opts.hasUpi ? "e2e@upi" : null, upiQrUrl: null },
    });
  });
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test("[BUG-2612-019] Needs your action is above the tiles and calendar; card shows time range, duration × rate and the capacity warning", async ({ page }) => {
  await mockPending(page, { hasUpi: true });
  await gotoDashboard(page, "/dashboard/venue/bookings");
  const main = page.getByRole("main");

  const heading = main.locator('h2[data-afa-section="pending"]');
  await expect(heading).toHaveText("Needs your action (1)");

  // Order: Needs your action, then the revenue tiles, then the calendar.
  const headingBox = await heading.boundingBox();
  const tileBox = await main.locator('[data-afa-stat="this-month"]').boundingBox();
  const calendarBox = await main.locator("[data-afa-calendar-body]").locator("..").boundingBox();
  expect(headingBox && tileBox && calendarBox, "heading, tile and calendar card are laid out").toBeTruthy();
  expect(headingBox!.y).toBeLessThan(tileBox!.y);
  expect(tileBox!.y).toBeLessThan(calendarBox!.y);

  const card = main.locator("div").filter({ hasText: TITLE }).filter({ has: page.locator("[data-afa-pending-line]") }).last();
  await expect(card.locator("[data-afa-pending-line]")).toHaveText("27 Dec 2026 · 8:00 pm – 11:00 pm · 3 hr × ₹2,500 = ₹7,500"); // batch 4 D item 3: was 20:00–23:00 (one clock style)
  // Exact text, not whitespace-normalised: no leading space before the date.
  expect(await card.locator("[data-afa-pending-line]").evaluate((el) => el.textContent)).toBe("27 Dec 2026 · 8:00 pm – 11:00 pm · 3 hr × ₹2,500 = ₹7,500"); // batch 4 D2 item 1: was 20:00–23:00
  await expect(card.locator("[data-afa-capacity-warning]")).toHaveText("This event is selling 100 seats — your venue holds 80.");

  // With UPI on file: Confirm stays the primary button, no add-UPI link.
  await expect(card.locator("[data-afa-primary]")).toContainText("Confirm");
  await expect(card.locator("[data-afa-add-upi]")).toHaveCount(0);
});

test("[BUG-2612-019] no UPI: Accept as cash only is the primary button, with a link to add UPI", async ({ page }) => {
  await mockPending(page, { hasUpi: false });
  await gotoDashboard(page, "/dashboard/venue/bookings");
  const card = page.getByRole("main").locator("div").filter({ hasText: TITLE }).filter({ has: page.locator("[data-afa-pending-line]") }).last();

  const primary = card.locator("[data-afa-primary]");
  await expect(primary).toHaveText(/Accept as cash only/);
  await expect(primary).toHaveAttribute("data-afa-accept-cash-only", "true");
  await expect(card.getByRole("button", { name: /^Confirm$/ })).toHaveCount(0);
  await expect(card.getByRole("button", { name: /Reject/ })).toBeVisible();
  const link = card.locator("[data-afa-add-upi]");
  await expect(link).toHaveText("Add UPI to accept online payment");
  await expect(link).toHaveAttribute("href", /\/dashboard\/venue\/edit/);
});

test("[BUG-2612-019] phone: the calendar is a one-line toggle until tapped; desktop: calendar shown, no toggle", async ({ page, isMobile }) => {
  await mockPending(page, { hasUpi: true });
  await gotoDashboard(page, "/dashboard/venue/bookings");
  const main = page.getByRole("main");
  const toggle = main.locator("[data-afa-calendar-toggle]");
  const body = main.locator("[data-afa-calendar-body]");

  if (isMobile) {
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toContainText(/\d{4} · \d+ bookings?/);
    await expect(body).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(body).toBeVisible();
  } else {
    await expect(toggle).toBeHidden();
    await expect(body).toBeVisible();
  }
});

test("[BUG-2612-019] nothing pending: no Needs your action section, the tiles come first", async ({ page }) => {
  await page.route("**/api/venues/my-bookings**", async (route) => {
    let res: Awaited<ReturnType<typeof route.fetch>>;
    let bookings: Record<string, unknown>[];
    try {
      res = await route.fetch();
      bookings = (await res.json()) as Record<string, unknown>[];
    } catch {
      return;
    }
    await route.fulfill({ response: res, json: bookings.filter((b) => b.status !== "PENDING") });
  });
  await gotoDashboard(page, "/dashboard/venue/bookings");
  const main = page.getByRole("main");
  await expect(main.locator('[data-afa-stat="this-month"]')).toBeVisible();
  await expect(main.locator('h2[data-afa-section="pending"]')).toHaveCount(0);
});

/**
 * BUG-2612-019 part B - UTR as proof (Hitesh, 20 Dec). The direct-pay panel
 * is fed from a mocked /api/venue-bookings/direct-pay (browser copy only,
 * nothing written, no action button clicked):
 * - payee (Vinayak, venue owner): amount from payer + marked-paid time, the
 *   UTR with Copy, the "check it in your bank app" helper, then the actions,
 *   and his own UPI ID + QR only inside a closed "Your payment details";
 * - before the payer marks paid: "Waiting for {payer} to pay";
 * - payer (Omkar, organiser): the 12-digit warning for "ABC", button still enabled.
 */
const DP_QR = "https://example.com/e2e-utr-upi-qr.png";

function directPayItem(over: Record<string, unknown>) {
  return {
    id: "e2e-utr",
    status: "PENDING",
    amount: 7500,
    fromDate: "2026-12-27T00:00:00.000Z",
    directPayStatus: "PAID_MARKED",
    payerReference: "123456789012",
    paidMarkedAt: "2026-12-20T09:00:00.000Z",
    expiresAt: "2099-01-01T00:00:00.000Z",
    confirmedAt: null,
    directRefundStatus: null,
    cancelledBy: null,
    cancelledAt: null,
    refundReceivedAt: null,
    venue: { name: "E2E Basement Stage", city: "Mumbai" },
    organiser: { orgName: "E2E Open Mic" },
    payee: { name: "E2E Owner", venueName: "E2E Basement Stage", upiId: "e2e@upi", upiQrUrl: DP_QR },
    ...over,
  };
}

async function mockDirectPay(page: Page, data: { asOrganiser: unknown[]; asOwner: unknown[] }) {
  await page.route("**/api/venue-bookings/direct-pay", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await route.fulfill({ json: data });
  });
}

test("[BUG-2612-019b] payee card: amount + UTR + Copy first, own UPI/QR only in a closed details", async ({ page }) => {
  await mockDirectPay(page, { asOrganiser: [], asOwner: [directPayItem({})] });
  await gotoDashboard(page, "/dashboard/venue/bookings");
  const card = page.locator('[data-afa-direct-pay-booking="e2e-utr"]');
  await expect(card.locator('[data-afa-direct-pay-chip="paymentMarked"]')).toBeVisible();

  await expect(card.locator("[data-afa-payee-paid-line]")).toContainText("₹7,500 from E2E Open Mic · marked paid ");
  await expect(card.locator("[data-afa-payee-utr]")).toHaveText("123456789012");
  await expect(card.locator("[data-afa-payee-utr-copy]")).toHaveText("Copy");
  await expect(card.locator("[data-afa-payee-check-help]")).toHaveText("Check this number in your bank or UPI app before confirming.");
  await expect(card.getByRole("button", { name: "Confirm payment received" })).toBeVisible();

  // Own details: closed <details> at the bottom, QR inside and hidden until opened.
  const details = card.locator("details[data-afa-payee-own-details]");
  await expect(details).not.toHaveAttribute("open", /.*/);
  await expect(details.locator("summary")).toHaveText("Your payment details (what the payer sees)");
  const qr = details.locator("[data-afa-payee-qr]");
  await expect(qr).toHaveCount(1);
  await expect(qr).toBeHidden();
  await expect(card.locator("[data-afa-payee-qr]")).toHaveCount(1);

  // DOM order: UTR, then the confirm button, then the own-details block.
  const order = await card.evaluate((el) => {
    const utr = el.querySelector("[data-afa-payee-utr]")!;
    const own = el.querySelector("details[data-afa-payee-own-details]")!;
    const confirm = [...el.querySelectorAll("button")].find((b) => b.textContent === "Confirm payment received")!;
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return { utrBeforeConfirm: before(utr, confirm), confirmBeforeOwn: before(confirm, own) };
  });
  expect(order).toEqual({ utrBeforeConfirm: true, confirmBeforeOwn: true });

  await card.scrollIntoViewIfNeeded();
  await card.screenshot({ path: `test-results/bug-2612-019b-payee-card-${test.info().project.name}.png` });

  await details.locator("summary").click();
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute("src", DP_QR);
});

test("[BUG-2612-019b] payee card: no reference given; before payment, waiting for the payer", async ({ page }) => {
  await mockDirectPay(page, {
    asOrganiser: [],
    asOwner: [
      directPayItem({ id: "e2e-utr-none", payerReference: null }),
      directPayItem({ id: "e2e-utr-waiting", directPayStatus: "AWAITING_PAYMENT", payerReference: null, paidMarkedAt: null }),
    ],
  });
  await gotoDashboard(page, "/dashboard/venue/bookings");

  const none = page.locator('[data-afa-direct-pay-booking="e2e-utr-none"]');
  await expect(none.locator("[data-afa-payee-no-utr]")).toHaveText("No reference given");
  await expect(none.locator("[data-afa-payee-utr]")).toHaveCount(0);

  const waiting = page.locator('[data-afa-direct-pay-booking="e2e-utr-waiting"]');
  await expect(waiting.locator("[data-afa-payee-waiting]")).toHaveText("Waiting for E2E Open Mic to pay");
  await expect(waiting.locator("details[data-afa-payee-own-details]")).not.toHaveAttribute("open", /.*/);
  await expect(waiting.locator("[data-afa-payee-qr]")).toBeHidden();
});

test.describe("[BUG-2612-019b] payer side", () => {
  test.use({ storageState: authFile("omkar") });

  test("payer sees UPI ID + QR on top and the 12-digit warning for ABC; I've paid stays enabled", async ({ page }) => {
    await mockDirectPay(page, {
      asOrganiser: [directPayItem({ id: "e2e-utr-payer", directPayStatus: "AWAITING_PAYMENT", payerReference: null, paidMarkedAt: null })],
      asOwner: [],
    });
    await gotoDashboard(page, "/dashboard/venue-requests");
    const card = page.locator('[data-afa-direct-pay-booking="e2e-utr-payer"]');
    await expect(card.locator('[data-afa-direct-pay-chip="awaitingPayment"]')).toBeVisible();

    // The payer still needs the payee's UPI ID + QR, shown open (no details wrapper).
    await expect(card.locator("[data-afa-payee-block] [data-afa-payee-upi]")).toHaveText("e2e@upi");
    await expect(card.locator("[data-afa-payee-qr]")).toBeVisible();
    await expect(card.locator("details[data-afa-payee-own-details]")).toHaveCount(0);

    const field = card.getByRole("textbox", { name: "UPI reference (UTR) — 12 digits" });
    await expect(card.locator("[data-afa-utr-field]")).toContainText(
      "Find it in your UPI app's payment details. The venue checks it in their bank app.",
    );
    await field.fill("ABC");
    await expect(card.locator("[data-afa-utr-warning]")).toHaveText("UPI references are usually 12 digits — check it");
    await expect(card.getByRole("button", { name: "I've paid" })).toBeEnabled();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/bug-2612-019b-payer-warning-${test.info().project.name}.png` });

    await field.fill("1234 5678 9012");
    await expect(card.locator("[data-afa-utr-warning]")).toHaveCount(0);
  });
});
