import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B4 (23 Dec 2026) - venue lost (or the event moved to another venue): the
 * ticket card offers "Keep my ticket" / "Get a full refund (₹X)", X = all
 * that was paid, fee included. The refund PATCH carries reason
 * venue_changed (not the buyer-cancel tiers). Keep hides the offer.
 *
 * As Atul, at 390 and 1440. Bookings and the PATCH are route mocks: nothing
 * is written, no refund is sent.
 */

test.use({ storageState: authFile("atul") });

function booking(id: string, title: string, offer: boolean) {
  return {
    id,
    seats: { General: 1 },
    tierNames: ["General"],
    totalAmount: 520,
    bookingFeeAmount: 20,
    status: "CONFIRMED",
    expiresAt: null,
    createdAt: "2026-09-01T10:00:00.000Z",
    cancelledAt: null,
    refundAmount: null,
    checkedInAt: null,
    ticketCode: `AFA-${id.slice(-4).toUpperCase()}-TEST`,
    companionTags: [],
    event: { id: `${id}-event`, title, date: "2030-03-14T00:00:00.000Z", startTime: "19:00", type: "COMEDY", posterImage: null, venue: offer ? null : { name: "Test Hall", city: "Pune" }, venueLost: offer },
    ...(offer ? { venueChangeRefund: { kind: "venue_lost", amount: 520 } } : {}),
  };
}

const BOOKINGS = [booking("e2e-b4-vc-lost", "B4 Venue Lost Night", true), booking("e2e-b4-vc-normal", "B4 Normal Night", false)];

async function mockTickets(page: Page) {
  const patches: { id: string; body: unknown }[] = [];
  await page.route(/\/api\/bookings\/my\/?$/, (route) => route.fulfill({ json: BOOKINGS }));
  await page.route(/\/api\/companions\/mine/, (route) => route.fulfill({ json: { tags: [] } }));
  await page.route(/\/api\/bookings\/(e2e-b4-vc-[^/?]+)\/?$/, (route) => {
    const id = route.request().url().match(/\/api\/bookings\/(e2e-b4-vc-[^/?]+)/)![1];
    if (route.request().method() === "PATCH") {
      patches.push({ id, body: route.request().postDataJSON() });
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { booking: { id } } });
  });
  return patches;
}

function card(page: Page, title: string) {
  return page.locator(".afa-tickets-grid > div").filter({ hasText: title });
}

test("[B4] venue lost: Keep my ticket / Get a full refund (₹520 incl. fee); refund sends venue_changed", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const patches = await mockTickets(page);
  await page.goto("/tickets/");

  const lost = card(page, "B4 Venue Lost Night");
  await expect(lost).toBeVisible({ timeout: 20_000 });
  await expect(lost.getByRole("button", { name: "Keep my ticket" })).toBeVisible();
  const refund = lost.getByRole("button", { name: "Get a full refund (₹520)" });
  await expect(refund).toBeVisible();
  await expect(card(page, "B4 Normal Night").locator("[data-afa-venue-change-offer]"), "no offer without a venue change").toHaveCount(0);

  await refund.click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toEqual({ id: "e2e-b4-vc-lost", body: { reason: "venue_changed" } });
});

test("[B4] Keep my ticket hides the offer and leaves the ticket alone", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const patches = await mockTickets(page);
  await page.goto("/tickets/");
  const lost = card(page, "B4 Venue Lost Night");
  await expect(lost).toBeVisible({ timeout: 20_000 });
  await lost.getByRole("button", { name: "Keep my ticket" }).click();
  await expect(lost.locator("[data-afa-venue-change-offer]")).toHaveCount(0);
  expect(patches).toHaveLength(0);
});
