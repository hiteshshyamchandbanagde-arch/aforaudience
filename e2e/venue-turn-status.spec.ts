import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * G4b (22 Dec 2026):
 * - GEN-2612-018 venue booking status coloured by whose turn it is:
 *   organiser event page at request-sent (amber, Message owner) and
 *   accepted-unpaid (orange, Pay now); owner Bookings card at needs-accept
 *   (orange "Your turn: accept or reject"). DRAFT badge note and the
 *   "Publish — goes live once the venue is confirmed" label.
 * - BUG-2612-047 18:00–21:01 at ₹2,000/hr reads "3 hr", not "3.5 hr", on
 *   both sides, next to the event times.
 *
 * T8: every API the pages read is mocked with page.route; nothing writes
 * to QA. At 390 and 1440 (rule viewports, both projects).
 */

const EVENT_ID = "e2e-g4b-turn-event";
const BOOKING_ID = "e2e-g4b-turn-vb";
const VENUE = { id: "e2e-g4b-venue", name: "E2E Turn Hall", city: "Pune", address: "1 Test Road", rateType: "HOURLY", hourlyRate: 2000, dailyRate: null, minDurationHours: null };

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("organiser event page", () => {
  test.use({ storageState: authFile("omkar") });

  function ownerEvent(over: { status?: string; directPayStatus?: string | null; durationHours?: number | null; snapshotHourlyRate?: number | null; amount?: number }) {
    return {
      id: EVENT_ID,
      title: "E2E venue turn status",
      description: "Mocked by e2e/venue-turn-status.spec.ts",
      type: "CONCERT",
      status: over.status ?? "DRAFT",
      date: "2027-01-23T00:00:00.000Z",
      startTime: "18:00",
      endTime: "21:01",
      isFree: false,
      ticketPrice: 300,
      ticketTiers: [],
      totalSeats: 100,
      availableSeats: 100,
      surpriseAct: false,
      venue: VENUE,
      applications: [],
      lineup: [],
      venueBooking: {
        id: BOOKING_ID,
        status: "PENDING",
        amount: over.amount ?? 6000,
        fromDate: "2027-01-23T00:00:00.000Z",
        toDate: "2027-01-23T00:00:00.000Z",
        platformFeeAmount: null,
        directPayStatus: over.directPayStatus ?? null,
        createdAt: "2026-12-22T10:30:00.000Z",
        expiresAt: over.directPayStatus === "AWAITING_PAYMENT" ? "2026-12-24T12:30:00.000Z" : null,
        agreedRateType: "HOURLY",
        durationHours: over.durationHours === undefined ? 3 : over.durationHours,
        snapshotHourlyRate: over.snapshotHourlyRate === undefined ? 2000 : over.snapshotHourlyRate,
      },
    };
  }

  async function mockEventPage(page: Page, event: unknown) {
    await page.route(`**/api/events/${EVENT_ID}/owner`, (route) => route.fulfill({ json: event }));
    await page.route("**/api/organisers/status", (route) => route.fulfill({ json: { walletBalance: 0 } }));
  }

  test("[GEN-2612-018] request sent: amber line waiting for the owner, Message owner, draft note, publish label", async ({ page }) => {
    await mockEventPage(page, ownerEvent({}));
    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}`);
    const turn = page.locator("[data-afa-venue-turn]");
    await expect(turn).toHaveAttribute("data-afa-venue-turn", "REQUEST_SENT");
    await expect(turn).toHaveAttribute("data-afa-venue-turn-tone", "amber");
    await expect(turn.locator("[data-afa-venue-turn-text]")).toContainText(/Waiting for E2E Turn Hall \(venue owner\) to accept · sent 22 Dec 2026, 4:00[\s\u202f]?pm/i);
    await expect(turn.getByRole("button", { name: "Message owner" })).toBeVisible();
    await expect(page.locator("[data-afa-venue-card]")).toHaveAttribute("data-afa-venue-card-tone", "amber");
    await expect(page.locator("[data-afa-draft-note]")).toHaveText("· not visible to audience yet");
    await expect(page.getByRole("button", { name: "Publish — goes live once the venue is confirmed" })).toBeVisible();
    await expect(page.locator("[data-afa-times-changed]")).toHaveCount(0);
    await page.screenshot({ path: `test-results/g4b-request-sent-${page.viewportSize()?.width}.png`, fullPage: true });
  });

  test("[BUG-2612-047] organiser card shows 3 hr × ₹2,000 next to 18:00–21:01, even for an old row with no snapshot", async ({ page }) => {
    // the QA row: NULL snapshot, amount ₹7,000 typed when the page said 3.5 hr
    await mockEventPage(page, ownerEvent({ durationHours: null, snapshotHourlyRate: null, amount: 7000 }));
    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}`);
    const hire = page.locator("[data-afa-venue-hire-line]");
    await expect(hire).toContainText("3 hr × ₹2,000 = ₹7,000");
    await expect(hire).not.toContainText("3.5 hr");
  });

  test("[GEN-2612-018] accepted unpaid: orange 'Your turn: pay' with Pay now and the deadline", async ({ page }) => {
    await mockEventPage(page, ownerEvent({ status: "PENDING_APPROVAL", directPayStatus: "AWAITING_PAYMENT" }));
    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}`);
    const turn = page.locator("[data-afa-venue-turn]");
    await expect(turn).toHaveAttribute("data-afa-venue-turn-tone", "orange");
    await expect(turn.locator("[data-afa-venue-turn-text]")).toContainText(/Your turn: pay ₹6,000 to E2E Turn Hall by 24 Dec 2026, 6:00[\s\u202f]?pm/i);
    await expect(turn.locator("[data-afa-turn-pay-now]")).toHaveAttribute("href", `/dashboard/venue-requests/#booking-${BOOKING_ID}`);
    await expect(page.locator("[data-afa-venue-card]")).toHaveAttribute("data-afa-venue-card-tone", "orange");
    await expect(page.locator("[data-afa-draft-note]")).toHaveCount(0);
    await page.screenshot({ path: `test-results/g4b-accepted-unpaid-${page.viewportSize()?.width}.png`, fullPage: true });
  });

  test("[BUG-2612-047] accepted booking whose event times changed shows the note", async ({ page }) => {
    // stored 2 hr at acceptance; the event now runs 18:00–21:01 (3 hr)
    await mockEventPage(page, ownerEvent({ status: "PENDING_APPROVAL", directPayStatus: "AWAITING_PAYMENT", durationHours: 2, amount: 4000 }));
    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}`);
    await expect(page.locator("[data-afa-times-changed]")).toHaveText("Event times changed after acceptance");
    await expect(page.locator("[data-afa-venue-hire-line]")).toContainText("2 hr × ₹2,000 = ₹4,000");
  });
});

test.describe("venue owner Bookings", () => {
  test.use({ storageState: authFile("vinayak") });

  test("[GEN-2612-018][BUG-2612-047] needs accept: orange 'Your turn: accept or reject', 3 hr next to 18:00–21:01", async ({ page }) => {
    const booking = {
      id: BOOKING_ID,
      fromDate: "2027-01-23T00:00:00.000Z",
      toDate: "2027-01-23T00:00:00.000Z",
      amount: 7000,
      status: "PENDING",
      createdAt: "2026-12-22T10:30:00.000Z",
      directPayStatus: null,
      durationHours: null,
      snapshotHourlyRate: null,
      venue: { ...VENUE, capacity: 120 },
      organiser: { orgName: "E2E Turn Org" },
      event: { id: EVENT_ID, title: "E2E venue turn status", date: "2027-01-23T00:00:00.000Z", startTime: "18:00", endTime: "21:01", totalSeats: 100 },
    };
    await page.route("**/api/venues/my-bookings**", (route) => route.fulfill({ json: [booking] }));
    await page.route("**/api/venue-owners/me", (route) =>
      route.request().method() === "GET" ? route.fulfill({ json: { id: "e2e-owner", upiId: "e2e@upi", upiQrUrl: null } }) : route.continue()
    );
    await page.route("**/api/venue-bookings/direct-pay", (route) => route.fulfill({ json: { asOrganiser: [], asOwner: [] } }));
    await gotoDashboard(page, "/dashboard/venue/bookings");
    const card = page.locator("[data-afa-owner-pending-card]");
    const turn = card.locator("[data-afa-venue-turn]");
    await expect(turn).toHaveAttribute("data-afa-venue-turn-tone", "orange");
    await expect(turn).toContainText("Your turn: accept or reject");
    await expect(card).toContainText("6:00 pm – 9:01 pm · 3 hr × ₹2,000 = ₹7,000"); // batch 4 D item 3: was 18:00–21:01 (one clock style)
    await expect(card).not.toContainText("3.5 hr");
    await page.screenshot({ path: `test-results/g4b-owner-needs-accept-${page.viewportSize()?.width}.png`, fullPage: true });
  });
});
