import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B4 part 2 (23 Dec 2026) - the date, time or city changed: the ticket card
 * shows the change note with the deadline, "Keep my ticket" (stored through
 * POST /api/bookings/[id]/keep-schedule) and "Get a full refund (₹X)"
 * (PATCH reason schedule_changed). Pay at entry / free: "Can't make it".
 * The Cancel button opens the offer instead of the refund tiers.
 *
 * As Atul, at 390 and 1440. Bookings, the PATCH and the keep POST are route
 * mocks: nothing is written, no refund is sent.
 */

test.use({ storageState: authFile("atul") });

// 2030-03-13 13:30 UTC = 13 Mar 2030, 7:00 pm IST.
const UNTIL = "2030-03-13T13:30:00.000Z";

function booking(id: string, title: string, amount: number, paymentMethod: string) {
  return {
    id,
    seats: { General: 1 },
    tierNames: ["General"],
    totalAmount: amount,
    bookingFeeAmount: amount > 0 ? 20 : 0,
    status: "CONFIRMED",
    paymentMethod,
    expiresAt: null,
    createdAt: "2026-09-01T10:00:00.000Z",
    cancelledAt: null,
    refundAmount: null,
    checkedInAt: null,
    ticketCode: `AFA-${id.slice(-4).toUpperCase()}-TEST`,
    companionTags: [],
    event: { id: `${id}-event`, title, date: "2030-03-14T00:00:00.000Z", startTime: "19:00", type: "COMEDY", posterImage: null, venue: { name: "Test Hall", city: "Pune" } },
    venueChangeRefund: { kind: "schedule_changed", amount: paymentMethod === "AT_ENTRY" ? 0 : amount, until: UNTIL },
  };
}

const BOOKINGS = [
  booking("e2e-b4s-paid", "B4 Moved Night", 520, "ONLINE"),
  booking("e2e-b4s-door", "B4 Door Night", 300, "AT_ENTRY"),
];

async function mockTickets(page: Page) {
  const calls: { id: string; method: string; path: string; body: unknown }[] = [];
  await page.route(/\/api\/bookings\/my\/?$/, (route) => route.fulfill({ json: BOOKINGS }));
  await page.route(/\/api\/companions\/mine/, (route) => route.fulfill({ json: { tags: [] } }));
  await page.route(/\/api\/bookings\/(e2e-b4s-[^/?]+)(\/keep-schedule)?\/?$/, (route) => {
    const url = route.request().url();
    const id = url.match(/\/api\/bookings\/(e2e-b4s-[^/?]+)/)![1];
    const method = route.request().method();
    if (method !== "GET") {
      calls.push({ id, method, path: url.includes("keep-schedule") ? "keep" : "booking", body: route.request().postDataJSON() });
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { booking: { id } } });
  });
  return calls;
}

function card(page: Page, title: string) {
  return page.locator(".afa-tickets-grid > div").filter({ hasText: title });
}

test("[B4 part 2] date changed: note with deadline, full refund (₹520 incl. fee) sends schedule_changed", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  const calls = await mockTickets(page);
  await page.goto("/tickets/");

  const paid = card(page, "B4 Moved Night");
  await expect(paid).toBeVisible({ timeout: 20_000 });
  await expect(paid.locator("[data-afa-schedule-change-note]")).toHaveText(
    /^The date, time or city changed\. Keep your ticket or get a full refund by 13 Mar 2030, 7:00\s?[pP][mM]\.$/
  );
  await expect(paid.getByRole("button", { name: "Keep my ticket" })).toBeVisible();
  await page.screenshot({ path: `test-results/b4s-ticket-schedule-offer-${vp}.png`, fullPage: true });

  await paid.getByRole("button", { name: "Get a full refund (₹520)" }).click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toEqual({ id: "e2e-b4s-paid", method: "PATCH", path: "booking", body: { reason: "schedule_changed" } });
});

test("[B4 part 2] pay at entry: Can't make it, no money; Keep my ticket is stored and hides the offer", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const calls = await mockTickets(page);
  await page.goto("/tickets/");

  const door = card(page, "B4 Door Night");
  await expect(door).toBeVisible({ timeout: 20_000 });
  await expect(door.getByRole("button", { name: "Can't make it" })).toBeVisible();
  await expect(door.getByRole("button", { name: /Get a full refund/ })).toHaveCount(0);

  await door.getByRole("button", { name: "Keep my ticket" }).click();
  await expect(door.locator("[data-afa-venue-change-offer]")).toHaveCount(0);
  expect(calls).toEqual([{ id: "e2e-b4s-door", method: "POST", path: "keep", body: null }]);
});

test("[B4 part 2] Cancel opens the offer instead of the refund tiers", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await mockTickets(page);
  await page.goto("/tickets/");
  const paid = card(page, "B4 Moved Night");
  await expect(paid).toBeVisible({ timeout: 20_000 });
  await paid.getByRole("button", { name: "Cancel ticket" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Get a full refund (₹520)");
  await expect(dialog).not.toContainText("Cancel this ticket?");
  await expect(dialog).not.toContainText("Less than 7 days before the show");
  await expect(dialog).not.toContainText("No refund: cancelled less than 7 days"); // refund-7: the new no-refund line
});
