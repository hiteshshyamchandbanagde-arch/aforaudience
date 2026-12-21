import type { Page } from "@playwright/test";
import { test, expect, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-042 - editing a LIVE event: the copy said "before publishing",
 * errors came one toast at a time and nothing scrolled to the field. Now
 * every error shows inline at once, the first invalid field is focused and
 * in view, one toast ("Fix these to save"), and no "before publishing".
 *
 * Owns its data (T8): the event read and PATCH are stubbed with page.route;
 * the save is blocked client-side, so nothing is sent or written. The
 * dispatch asks for 390; it also runs at 1440 (desktop project) for free.
 *
 * Regression shape: on origin/qa the fee check runs first as a toast
 * ("...before publishing...") and returns, so no inline error renders and
 * the seat error never shows.
 */

const MOCK_EVENT_ID = "e2emock2612evt0042";

function inAWeek(): string {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const LIVE_EVENT = {
  id: MOCK_EVENT_ID,
  title: "E2E mock: live edit validation",
  description: "Stubbed live event for BUG-2612-042.",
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
  defaultCompensationType: "PAID",
  defaultFeeAmount: null,
  defaultBuyInAmount: null,
  venue: null,
  venueBooking: null,
  ticketTiers: [],
  celebrities: [],
  panelists: [],
  lineup: [],
};

async function stub(page: Page) {
  const writes = { patch: 0 };
  await page.route("**/api/platform-settings/launch-waves**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ W1: true, W2: true, W3: true, W4: true }) })
  );
  await page.route(/\/api\/venues\/?(\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.route(new RegExp(`/api/events/${MOCK_EVENT_ID}/owner`), (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(LIVE_EVENT) })
  );
  await page.route(new RegExp(`/api/events/${MOCK_EVENT_ID}/?(\\?.*)?$`), (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    writes.patch++;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(LIVE_EVENT) });
  });
  return writes;
}

test.describe("BUG-2612-042 live event edit validation (Omkar, stubbed)", () => {
  test.use({ storageState: authFile("omkar") });

  test("[BUG-2612-042] two invalid fields on a live event: both inline, first focused + in view, sensible copy @390", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const writes = await stub(page);
    await page.goto(`/dashboard/organiser/events/${MOCK_EVENT_ID}/edit/`);
    await hideFloatingOverlays(page);

    const seats = page.locator('input[name="totalSeats"]');
    await expect(seats).toHaveValue("50");
    // Invalid #1: 0 seats. Invalid #2: Paid compensation with no fee (the mock event is PAID, fee blank).
    await seats.fill("0");
    await expect(page.locator('[data-afa-edit-field="defaultFeeAmount"]')).toHaveValue("");

    await page.locator("[data-afa-save-event]").click();

    await expect(page.getByTestId("event-limit-error-seats")).toBeVisible();
    await expect(page.getByTestId("event-edit-error-fee")).toBeVisible();
    await expect(page.getByTestId("event-edit-error-fee")).not.toContainText("before publishing");
    await expect(page.getByText(/before publishing/i)).toHaveCount(0);

    // The first invalid field (seats, first in the form) is focused and on screen.
    await expect(seats).toBeFocused();
    await expect(seats).toBeInViewport();

    // One toast at most, with the save-fitting copy.
    const toasts = page.locator("[data-afa-toast]");
    await expect(toasts.filter({ hasText: "Fix these to save" })).toHaveCount(1);
    expect(await toasts.count()).toBeLessThanOrEqual(1);
    expect(writes.patch, "nothing is sent while the form has errors").toBe(0);
  });
});
