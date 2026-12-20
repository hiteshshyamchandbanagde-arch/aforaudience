import type { Page } from "@playwright/test";
import { test, expect, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-020 - event seat/price limits, inline at the field, on Create
 * and Edit (the server side is covered by scripts/event-limits.test.ts).
 * BUG-2612-022 - after Create / Edit save the organiser lands on that
 * event's organiser page, never the public home page.
 *
 * Owns its data (T8): /api/venues, the event owner read, POST /api/events
 * and PATCH /api/events/:id are all stubbed with page.route, so nothing is
 * written to QA and no shared event is read. Runs at 390 and 1440 via
 * useRuleViewport (phone project = 390, desktop = 1440).
 */

// Literals on purpose (not imported from the dictionaries): a copy change
// has to change this spec too.
const SEATS_OVER_VENUE = "This venue holds 80. Lower total seats to 80 or fewer.";
const PRICE_TOO_HIGH = "Ticket price can be at most ₹50,000.";
const SAVE_DRAFT = "Save as Draft";

const MOCK_EVENT_ID = "e2emock2612evt0001";
const MOCK_VENUE = {
  id: "e2emock2612venue01",
  name: "Bandra Mock Stage",
  city: "Mumbai",
  capacity: 80,
  seatMap: null,
  seatingMode: "GENERAL_ADMISSION",
  rateType: "FLEXIBLE",
};

function inAWeek(): string {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function mockEvent(over: Record<string, unknown> = {}) {
  return {
    id: MOCK_EVENT_ID,
    title: "E2E mock: limits",
    description: "Stubbed event for BUG-2612-020/022.",
    type: "COMEDY",
    status: "DRAFT",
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
    venue: null,
    venueBooking: null,
    ticketTiers: [],
    celebrities: [],
    panelists: [],
    lineup: [],
    ...over,
  };
}

const ALL_WAVES_OPEN = { W1: true, W2: true, W3: true, W4: true };

/** Stubs every read/write the two forms make; returns the write counters. */
async function stubEventApis(page: Page, event: Record<string, unknown> | null) {
  const writes = { post: 0, patch: 0 };
  await page.route("**/api/platform-settings/launch-waves**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ALL_WAVES_OPEN) })
  );
  await page.route(/\/api\/venues\/?(\?.*)?$/, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([MOCK_VENUE]) })
  );
  await page.route(/\/api\/events\/?(\?.*)?$/, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    writes.post++;
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(mockEvent()) });
  });
  await page.route(new RegExp(`/api/events/${MOCK_EVENT_ID}/owner`), (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(event ?? mockEvent()) })
  );
  await page.route(new RegExp(`/api/events/${MOCK_EVENT_ID}/?(\\?.*)?$`), (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    writes.patch++;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(event ?? mockEvent()) });
  });
  return writes;
}

// Screenshot for review, attached to the report. Not a toHaveScreenshot
// baseline yet: none could be generated in the dispatch run (no e2e runs);
// promote once a PR run has produced the images.
async function shot(page: Page, name: string) {
  await test.info().attach(name, { body: await page.screenshot({ fullPage: false }), contentType: "image/png" });
}

async function fillCreateBasics(page: Page) {
  await page.locator('input[name="title"]').fill("E2E mock: limits");
  await page.locator('textarea[name="description"]').fill("Stubbed event for BUG-2612-020/022.");
  await page.locator('input[name="date"]').fill(inAWeek());
  await page.locator('input[name="startTime"]').fill("19:00");
  await page.locator('input[name="endTime"]').fill("21:00");
}

test.describe("BUG-2612-020/022 event limits + landing after save (Omkar, stubbed)", () => {
  test.use({ storageState: authFile("omkar") });

  test("[BUG-2612-020] Create: 100 seats at an 80-cap venue -> inline error, nothing sent; screenshot @390/@1440", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const writes = await stubEventApis(page, null);
    await page.goto("/dashboard/organiser/events/create/");
    await hideFloatingOverlays(page);
    await fillCreateBasics(page);
    await page.locator("select[data-afa-venue-select]").selectOption(MOCK_VENUE.id);
    await page.locator('input[name="totalSeats"]').fill("100");
    await page.getByRole("button", { name: SAVE_DRAFT }).click();

    const err = page.getByTestId("event-limit-error-seats");
    await expect(err).toHaveText(SEATS_OVER_VENUE);
    await expect(page.locator('input[name="totalSeats"]')).toHaveAttribute("aria-invalid", "true");
    expect(writes.post).toBe(0);
    await err.scrollIntoViewIfNeeded();
    await shot(page, `event-limits-create-seats-${isMobile ? 390 : 1440}`);

    // Fixing the field clears the inline error.
    await page.locator('input[name="totalSeats"]').fill("80");
    await expect(err).toHaveCount(0);
  });

  test("[BUG-2612-022] Create: Save as Draft lands on the new event's organiser page, not /", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const writes = await stubEventApis(page, null);
    await page.goto("/dashboard/organiser/events/create/");
    await hideFloatingOverlays(page);
    await fillCreateBasics(page);
    await page.locator('input[name="totalSeats"]').fill("50");
    await page.getByRole("button", { name: SAVE_DRAFT }).click();

    await page.waitForURL(new RegExp(`/dashboard/organiser/events/${MOCK_EVENT_ID}/?$`));
    expect(writes.post).toBe(1);
    expect(new URL(page.url()).pathname).not.toBe("/");
  });

  test("[BUG-2612-020] Edit: 100 seats at an 80-cap venue -> inline error, nothing sent", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const writes = await stubEventApis(page, mockEvent({ venue: { id: MOCK_VENUE.id }, totalSeats: 100 }));
    await page.goto(`/dashboard/organiser/events/${MOCK_EVENT_ID}/edit/`);
    await hideFloatingOverlays(page);
    await expect(page.locator('input[name="totalSeats"]')).toHaveValue("100");
    await page.getByRole("button", { name: SAVE_DRAFT }).click();

    await expect(page.getByTestId("event-limit-error-seats")).toHaveText(SEATS_OVER_VENUE);
    expect(writes.patch).toBe(0);
  });

  test("[BUG-2612-020] Edit: ₹13,00,000 ticket -> inline price error, nothing sent; screenshot @390/@1440", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const writes = await stubEventApis(page, mockEvent({ isFree: false, paymentMode: "PAY_AT_ENTRY", ticketPrice: 1300000 }));
    await page.goto(`/dashboard/organiser/events/${MOCK_EVENT_ID}/edit/`);
    await hideFloatingOverlays(page);
    await expect(page.locator('input[name="totalSeats"]')).toHaveValue("50");
    await page.getByRole("button", { name: SAVE_DRAFT }).click();

    const err = page.getByTestId("event-limit-error-price");
    await expect(err).toHaveText(PRICE_TOO_HIGH);
    expect(writes.patch).toBe(0);
    await err.scrollIntoViewIfNeeded();
    await shot(page, `event-limits-edit-price-${isMobile ? 390 : 1440}`);
  });

  test("[BUG-2612-022] Edit: a valid save stays on that event's organiser page, not /", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const writes = await stubEventApis(page, mockEvent());
    await page.goto(`/dashboard/organiser/events/${MOCK_EVENT_ID}/edit/`);
    await hideFloatingOverlays(page);
    await expect(page.locator('input[name="totalSeats"]')).toHaveValue("50");
    await page.getByRole("button", { name: SAVE_DRAFT }).click();

    await page.waitForURL(new RegExp(`/dashboard/organiser/events/${MOCK_EVENT_ID}/?$`));
    expect(writes.patch).toBe(1);
    expect(new URL(page.url()).pathname).not.toBe("/");
  });
});
