import { test, expect, gotoDashboard, AFTER_WRITE } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * Batch 2612 A (20 Dec 2026) - direct-pay honesty + naming:
 * - BUG-2612-021 the venue owner's accept toast says "waiting for … to pay",
 *   the organiser's event page says "Venue accepted — pay ₹…" / "Payment
 *   marked — …" with a Pay now link, and the venue Bookings page refetches
 *   when the tab becomes visible again;
 * - BUG-2612-024 the organiser's page is "Venue requests" / "VENUE BOOKINGS";
 * - BUG-2612-026 "No booking requests yet" is absent while a direct-pay card shows.
 * (BUG-2612-025, ₹ in pushes, is covered by scripts/direct-pay-honesty.test.ts.)
 *
 * T8: every API the pages read is mocked with page.route and nothing writes
 * to QA - the accept PATCH and the publish re-check are fulfilled here.
 * At 390 and 1440.
 */

const BOOKING_ID = "e2e-dp-honesty-vb";
const EVENT_ID = "e2e-dp-honesty-event";
const ORG = "E2E Direct Pay Org";

function directPayItem(directPayStatus: "AWAITING_PAYMENT" | "PAID_MARKED") {
  return {
    id: BOOKING_ID,
    status: "PENDING",
    amount: 7500,
    fromDate: "2027-01-23T00:00:00.000Z",
    directPayStatus,
    payerReference: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    venue: { name: "E2E Blue Room", city: "Pune" },
    organiser: { orgName: ORG },
    payee: { name: "E2E Owner", venueName: "E2E Blue Room", upiId: "e2e@upi", upiQrUrl: null },
  };
}

async function mockDirectPay(page: Page, asOrganiser: unknown[], asOwner: unknown[] = []) {
  await page.route("**/api/venue-bookings/direct-pay", (route) => route.fulfill({ json: { asOrganiser, asOwner } }));
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("venue owner", () => {
  test.use({ storageState: authFile("vinayak") });

  const pendingBooking = {
    id: BOOKING_ID,
    fromDate: "2027-01-23T00:00:00.000Z",
    toDate: "2027-01-23T00:00:00.000Z",
    amount: 7500,
    status: "PENDING",
    createdAt: "2026-12-20T00:00:00.000Z",
    directPayStatus: null,
    venue: { id: "e2e-venue", name: "E2E Blue Room", city: "Pune", capacity: 120, rateType: "HOURLY", hourlyRate: 2500, dailyRate: null, minDurationHours: null },
    organiser: { orgName: ORG },
    event: { id: EVENT_ID, title: "E2E direct-pay honesty", date: "2027-01-23T00:00:00.000Z", startTime: "20:00", endTime: "23:00", totalSeats: 100 },
  };

  async function mockOwnerPage(page: Page, onBookingsFetch?: () => void) {
    await page.route("**/api/venues/my-bookings**", (route) => {
      onBookingsFetch?.();
      return route.fulfill({ json: [pendingBooking] });
    });
    await page.route("**/api/venue-owners/me", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: { id: "e2e-owner", bio: null, upiId: "e2e@upi", upiQrUrl: null } })
        : route.continue()
    );
    await mockDirectPay(page, []);
  }

  test("[BUG-2612-021] accepting on the direct-pay path says waiting for payment, not Booking confirmed", async ({ page }) => {
    await mockOwnerPage(page);
    // The server's real answer for a UPI accept: still PENDING, awaiting payment.
    await page.route(`**/api/venue-bookings/${BOOKING_ID}`, (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ json: { ...pendingBooking, status: "PENDING", directPayStatus: "AWAITING_PAYMENT" } })
        : route.continue()
    );
    await gotoDashboard(page, "/dashboard/venue/bookings");
    const card = page
      .getByRole("main")
      .locator("div")
      .filter({ hasText: "E2E direct-pay honesty" })
      .filter({ has: page.locator("[data-afa-primary]") })
      .last();
    await card.locator("[data-afa-primary]").click();
    // BUG-2612-035 - accepting now asks first in the in-app dialog.
    await page.locator("[data-afa-confirm-ok]").click();

    const toast = page.locator('[data-afa-toast="success"]');
    await expect(toast).toBeVisible(AFTER_WRITE);
    await expect(toast).toContainText(`Accepted. Waiting for ${ORG} to pay ₹7,500.`);
    await expect(toast).not.toContainText("Booking confirmed.");
  });

  test("[BUG-2612-021] coming back to the tab refetches bookings (Payment marked shows without F5)", async ({ page }) => {
    let fetches = 0;
    await mockOwnerPage(page, () => {
      fetches++;
    });
    await gotoDashboard(page, "/dashboard/venue/bookings");
    await expect.poll(() => fetches).toBeGreaterThan(0);
    const before = fetches;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => fetches).toBeGreaterThan(before);
  });
});

test.describe("organiser", () => {
  test.use({ storageState: authFile("omkar") });

  function ownerEvent(directPayStatus: "AWAITING_PAYMENT" | "PAID_MARKED") {
    return {
      id: EVENT_ID,
      title: "E2E direct-pay honesty",
      description: "Mocked by e2e/direct-pay-honesty.spec.ts",
      type: "CONCERT",
      status: "PENDING_APPROVAL",
      date: "2027-01-23T00:00:00.000Z",
      startTime: "20:00",
      endTime: "23:00",
      isFree: false,
      ticketPrice: 300,
      ticketTiers: [],
      totalSeats: 100,
      availableSeats: 100,
      surpriseAct: false,
      venue: { id: "e2e-venue", name: "E2E Blue Room", city: "Pune", address: "1 Test Road" },
      applications: [],
      lineup: [],
      venueBooking: {
        id: BOOKING_ID,
        status: "PENDING",
        amount: 7500,
        fromDate: "2027-01-23T00:00:00.000Z",
        toDate: "2027-01-23T00:00:00.000Z",
        platformFeeAmount: null,
        directPayStatus,
      },
    };
  }

  async function mockEventPage(page: Page, directPayStatus: "AWAITING_PAYMENT" | "PAID_MARKED") {
    await page.route(`**/api/events/${EVENT_ID}/owner`, (route) => route.fulfill({ json: ownerEvent(directPayStatus) }));
    await page.route("**/api/organisers/status", (route) => route.fulfill({ json: { walletBalance: 0 } }));
    // "Check approval status" re-check: the server keeps it PENDING_APPROVAL.
    await page.route(`**/api/events/${EVENT_ID}`, (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ json: { id: EVENT_ID, status: "PENDING_APPROVAL" } })
        : route.continue()
    );
  }

  test("[BUG-2612-021] awaiting payment: event page says Venue accepted — pay ₹7,500, with Pay now, and Check approval status says the same", async ({ page }) => {
    await mockEventPage(page, "AWAITING_PAYMENT");
    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}`);
    const line = page.locator("[data-afa-venue-booking-line]");
    await expect(line).toHaveText("Venue accepted — pay ₹7,500");
    await expect(page.getByText(/booking pending/i)).toHaveCount(0);
    const payNow = page.locator("[data-afa-pay-now]");
    await expect(payNow).toHaveText("Pay now");
    await expect(payNow).toHaveAttribute("href", `/dashboard/venue-requests/#booking-${BOOKING_ID}`);

    await page.getByRole("button", { name: "Check approval status" }).click();
    await expect(page.locator('[data-afa-toast="success"]')).toContainText("Venue accepted — pay ₹7,500", AFTER_WRITE);
  });

  test("[BUG-2612-021] payment marked: event page says waiting for the venue to confirm, no Pay now", async ({ page }) => {
    await mockEventPage(page, "PAID_MARKED");
    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}`);
    await expect(page.locator("[data-afa-venue-booking-line]")).toHaveText("Payment marked — waiting for the venue to confirm");
    await expect(page.locator("[data-afa-pay-now]")).toHaveCount(0);
  });

  test("[BUG-2612-024/026] Venue requests page: new name, Pay now anchor target, no empty state above a direct-pay card", async ({ page }) => {
    await page.route("**/api/venue-booking-requests", (route) => route.fulfill({ json: [] }));
    await mockDirectPay(page, [directPayItem("AWAITING_PAYMENT")]);
    await gotoDashboard(page, `/dashboard/venue-requests#booking-${BOOKING_ID}`);
    const main = page.getByRole("main");

    await expect(main.locator(`#booking-${BOOKING_ID}`)).toBeVisible();
    await expect(main.getByText("No booking requests yet")).toHaveCount(0);
    await expect(main.getByText(/^venue bookings$/i).first()).toBeVisible();
    await expect(main.getByText(/flexible-rate negotiations/i)).toHaveCount(0);

    // Sidebar (1440) / tab bar (390): the organiser entry is "Venue requests".
    // (Omkar is also a venue owner; that side's entry keeps its own name.)
    const nav = page.locator('a[href^="/dashboard/venue-requests"]').filter({ visible: true });
    await expect(nav.filter({ hasText: "Venue requests" }).first()).toBeVisible();
  });

  test("[BUG-2612-026] no cards of any kind: the empty state shows", async ({ page }) => {
    await page.route("**/api/venue-booking-requests", (route) => route.fulfill({ json: [] }));
    await mockDirectPay(page, []);
    await gotoDashboard(page, "/dashboard/venue-requests");
    await expect(page.getByRole("main").getByText("No booking requests yet")).toBeVisible();
  });
});
