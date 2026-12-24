import type { Page } from "@playwright/test";
import { test, expect, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * Batch 2 (24 Dec 2026) - moving a live event to a venue in another city
 * opens the full refund offer, so the edit page asks first, with the same
 * popup as a date/time move. Order: the event PATCH is sent first and told
 * about the new venue (nextVenueId), so ONE popup covers date/time and city;
 * "Cancel" there saves nothing and sends no venue request. On "Save and
 * offer refunds" the PATCH is re-sent with confirmScheduleRefund and the venue
 * request carries the confirm (the server sends the one push).
 *
 * Owns its data (T8): the event read, venues, PATCH and venue POST are
 * stubbed with page.route; nothing is written. As Omkar (organiser), at 390
 * (mobile-chrome) and 1440 (desktop).
 */

const EVENT_ID = "e2emock1224venuemove";

function inAWeek(): string {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const PUNE = { id: "e2e-vm-pune", name: "E2E Pune Hall", city: "Pune", capacity: 100, rateType: null };
const MUMBAI = { id: "e2e-vm-mumbai", name: "E2E Mumbai Hall", city: "Mumbai", capacity: 100, rateType: null };

const LIVE_EVENT = {
  id: EVENT_ID,
  title: "E2E mock: venue move",
  description: "Stubbed live event for the venue move confirm.",
  type: "COMEDY",
  status: "APPROVED",
  date: `${inAWeek()}T00:00:00.000Z`,
  startTime: "19:00",
  endTime: "21:00",
  isFree: true,
  paymentMode: "FREE",
  ticketPrice: null,
  totalSeats: 50,
  surpriseAct: false,
  plusOnesRequired: 0,
  termsChecklist: [],
  defaultCompensationType: "FREE",
  defaultFeeAmount: null,
  defaultBuyInAmount: null,
  venue: PUNE,
  venueBooking: { id: "e2e-vm-booking", status: "CONFIRMED", amount: 0 },
  ticketTiers: [],
  celebrities: [],
  panelists: [],
  lineup: [],
};

type Call = { method: string; path: "event" | "venue"; body: Record<string, unknown> };

async function stub(page: Page) {
  const calls: Call[] = [];
  await page.route("**/api/platform-settings/launch-waves**", (route) =>
    route.fulfill({ json: { W1: true, W2: true, W3: true, W4: true } })
  );
  await page.route(/\/api\/venues\/?(\?.*)?$/, (route) => route.fulfill({ json: [PUNE, MUMBAI] }));
  await page.route(new RegExp(`/api/events/${EVENT_ID}/owner`), (route) => route.fulfill({ json: LIVE_EVENT }));
  await page.route(new RegExp(`/api/events/${EVENT_ID}/?(\\?.*)?$`), (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const body = route.request().postDataJSON();
    calls.push({ method: "PATCH", path: "event", body });
    if (body.confirmScheduleRefund !== true) {
      return route.fulfill({
        status: 409,
        json: { error: "2 bookings will be offered a full refund (up to ₹1,040, from your Razorpay account).", code: "SCHEDULE_REFUND_CONFIRM", count: 2, maxAmount: 1040 },
      });
    }
    return route.fulfill({ json: LIVE_EVENT });
  });
  await page.route(/\/api\/venue-bookings\/?$/, (route) => {
    calls.push({ method: route.request().method(), path: "venue", body: route.request().postDataJSON() });
    return route.fulfill({ status: 201, json: { id: "e2e-vm-new" } });
  });
  // The save goes on to the event page; keep it a stub too.
  await page.route(new RegExp(`/dashboard/organiser/events/${EVENT_ID}/?$`), (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>saved</body></html>" })
  );
  return calls;
}

async function openAndMove(page: Page, isMobile: boolean) {
  await useRuleViewport(page, isMobile);
  const calls = await stub(page);
  await page.goto(`/dashboard/organiser/events/${EVENT_ID}/edit/`);
  await hideFloatingOverlays(page);
  const select = page.locator("[data-afa-venue-select]");
  await expect(select).toHaveValue(PUNE.id, { timeout: 20_000 });
  await select.selectOption(MUMBAI.id);
  await page.locator('[data-afa-edit-field="bookingAmount"]').fill("0");
  await page.locator("[data-afa-save-event]").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return { calls, dialog };
}

test.describe("Batch 2: venue move to another city asks first (Omkar, stubbed)", () => {
  test.use({ storageState: authFile("omkar") });

  test("[Batch 2] one popup with the count and up to ₹X; Cancel saves nothing and books no venue", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    const { calls, dialog } = await openAndMove(page, isMobile);

    await expect(dialog).toContainText("Save this change?");
    await expect(dialog).toContainText("2 booking(s) will be offered a full refund (up to ₹1,040, from your Razorpay account).");
    await expect(dialog.getByRole("button", { name: "Save and offer refunds" })).toBeVisible();
    await page.screenshot({ path: `test-results/batch2-venue-move-confirm-${vp}.png`, fullPage: false });

    // The PATCH was told about the new venue, so the popup covers the city.
    expect(calls).toHaveLength(1);
    expect(calls[0].body.nextVenueId).toBe(MUMBAI.id);
    expect(calls[0].body.confirmScheduleRefund).toBeUndefined();

    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await page.waitForTimeout(500);
    expect(calls.map((c) => c.path), "no confirmed PATCH, no venue request").toEqual(["event"]);
    await expect(page.locator("[data-afa-toast]").filter({ hasText: "Event saved." })).toHaveCount(0);
  });

  test("[Batch 2] confirm: PATCH re-sent with the confirm, then one venue request carrying it", async ({ page, isMobile }) => {
    const { calls, dialog } = await openAndMove(page, isMobile);
    await dialog.getByRole("button", { name: "Save and offer refunds" }).click();

    await expect.poll(() => calls.length).toBe(3);
    expect(calls[1]).toMatchObject({ method: "PATCH", path: "event", body: { confirmScheduleRefund: true, nextVenueId: MUMBAI.id } });
    expect(calls[2]).toMatchObject({ method: "POST", path: "venue", body: { venueId: MUMBAI.id, eventId: EVENT_ID, confirmScheduleRefund: true } });
    // One popup only: no second dialog for the venue step.
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
