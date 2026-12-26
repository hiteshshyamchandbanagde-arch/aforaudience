import type { Page } from "@playwright/test";
import { test, expect, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { expectIsolatedShot } from "./helpers/isolated-shot";

/**
 * Batch 3 item 1 (decided 23 Dec 2026) - editing an event after the venue
 * owner accepted. Owns its data (T8): the event read, venues and PATCH are
 * stubbed with page.route; nothing is written. As Omkar, at 390 and 1440.
 *   - paid venue: date, start, end and venue are disabled with "Venue is
 *     paid. To change date/time, message the owner or cancel the booking.";
 *     other fields stay editable;
 *   - accepted, not paid: a date change gets ONE popup saying both "This
 *     sends the booking back to the venue owner for approval." and the
 *     holders' refund offer; "Cancel" saves nothing; "Save and send" re-sends
 *     the PATCH with confirmVenueReapproval and confirmScheduleRefund.
 * The rule and the server side (409 before any write, re-approval in the
 * same transaction, slot check, push) are scripts/venue-edit-lock.test.ts.
 */

const EVENT_ID = "e2emock1226venuelock";

function inAWeek(days = 7): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const PUNE = { id: "e2e-vl-pune", name: "E2E Pune Hall", city: "Pune", capacity: 100, rateType: null };

function liveEvent(lock: "paid" | "accepted_unpaid") {
  return {
    id: EVENT_ID,
    title: "E2E mock: venue lock",
    description: "Stubbed live event for the venue lock.",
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
    venueBooking: { id: "e2e-vl-booking", status: lock === "paid" ? "CONFIRMED" : "PENDING", directPayStatus: lock === "paid" ? "CONFIRMED" : "AWAITING_PAYMENT", amount: 0 },
    venueEditLock: lock,
    ticketTiers: [],
    celebrities: [],
    panelists: [],
    lineup: [],
  };
}

type Call = { body: Record<string, unknown> };

async function stub(page: Page, lock: "paid" | "accepted_unpaid") {
  const calls: Call[] = [];
  const ev = liveEvent(lock);
  await page.route("**/api/platform-settings/launch-waves**", (route) => route.fulfill({ json: { W1: true, W2: true, W3: true, W4: true } }));
  await page.route(/\/api\/venues\/?(\?.*)?$/, (route) => route.fulfill({ json: [PUNE] }));
  await page.route(new RegExp(`/api/events/${EVENT_ID}/owner`), (route) => route.fulfill({ json: ev }));
  await page.route(new RegExp(`/api/events/${EVENT_ID}/?(\\?.*)?$`), (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const body = route.request().postDataJSON();
    calls.push({ body });
    if (body.confirmVenueReapproval !== true) {
      return route.fulfill({
        status: 409,
        json: {
          error: "This sends the booking back to the venue owner for approval.",
          code: "VENUE_REAPPROVAL_CONFIRM",
          fields: ["date"],
          scheduleRefund: { error: "x", code: "SCHEDULE_REFUND_CONFIRM", count: 2, maxAmount: 1040 },
        },
      });
    }
    return route.fulfill({ json: ev });
  });
  await page.route(new RegExp(`/dashboard/organiser/events/${EVENT_ID}/?$`), (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>saved</body></html>" })
  );
  return calls;
}

test.describe("Batch 3 item 1: event edit after the venue accepted (Omkar, stubbed)", () => {
  test.use({ storageState: authFile("omkar") });

  test("[B3-1 lock] paid venue: date, times and venue disabled with the note; title still editable", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    await stub(page, "paid");
    await page.goto(`/dashboard/organiser/events/${EVENT_ID}/edit/`);
    await hideFloatingOverlays(page);
    const select = page.locator("[data-afa-venue-select]");
    await expect(select).toHaveValue(PUNE.id, { timeout: 20_000 });
    await expect(select).toBeDisabled();
    await expect(page.locator('input[name="date"]')).toBeDisabled();
    await expect(page.locator('input[name="startTime"]')).toBeDisabled();
    await expect(page.locator('input[name="endTime"]')).toBeDisabled();
    const note = page.locator("[data-afa-venue-paid-locked]");
    await expect(note).toHaveText("Venue is paid. To change date/time, message the owner or cancel the booking.");
    await expect(page.locator('input[name="title"]')).toBeEnabled();
    await expectIsolatedShot(note, `event-edit-venue-paid-locked-${vp}.png`);
  });

  test("[B3-1 re-approval] accepted venue: one popup says both; Cancel saves nothing; confirm sends both flags", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    const calls = await stub(page, "accepted_unpaid");
    await page.goto(`/dashboard/organiser/events/${EVENT_ID}/edit/`);
    await hideFloatingOverlays(page);
    const date = page.locator('input[name="date"]');
    await expect(date).toBeEnabled({ timeout: 20_000 });
    await expect(page.locator("[data-afa-venue-paid-locked]")).toHaveCount(0);
    await date.fill(inAWeek(8));
    await page.locator("[data-afa-save-event]").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Send the booking back to the venue owner?");
    await expect(dialog).toContainText("This sends the booking back to the venue owner for approval.");
    // Batch 4 C2 item 2 - the count reads "2 bookings" (was "2 booking(s)").
    await expect(dialog).toContainText("2 bookings will be offered a full refund (up to ₹1,040, from your Razorpay account).");
    await page.screenshot({ path: `test-results/b3-1-reapproval-confirm-${vp}.png`, fullPage: false });

    // Cancel: nothing more is sent.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.confirmVenueReapproval).toBeUndefined();

    // Again, and yes: one more PATCH with both confirms.
    await page.locator("[data-afa-save-event]").click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Save and send" }).click();
    await expect.poll(() => calls.length).toBe(3);
    expect(calls[2].body.confirmVenueReapproval).toBe(true);
    expect(calls[2].body.confirmScheduleRefund).toBe(true);
  });
});
