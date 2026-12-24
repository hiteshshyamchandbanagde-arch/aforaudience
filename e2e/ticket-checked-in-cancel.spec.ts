import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B4 (23 Dec 2026) - a ticket already checked in at the door can't be
 * cancelled by the buyer: My Tickets shows no Cancel ticket button on it
 * (PATCH /api/bookings/[id] answers 409 "This ticket has already been
 * checked in." - covered by scripts/refund-policy.test.ts isCheckedIn).
 *
 * Batch 2 (24 Dec 2026) - the same for a ticket paid at the door
 * (entryPaidAt) and one where only a guest went in (/api/bookings/my sends
 * usedAtDoor): the API refuses both (USED_AT_DOOR), so no Cancel button.
 *
 * As Atul, at 390 and 1440. Every booking is served by a route mock: nothing
 * is written to the database.
 */

test.use({ storageState: authFile("atul") });

function booking(id: string, title: string, checkedInAt: string | null, extra: Record<string, unknown> = {}) {
  return {
    ...extra,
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
    checkedInAt,
    ticketCode: `AFA-${id.slice(-4).toUpperCase()}-TEST`,
    companionTags: [],
    event: { id: `${id}-event`, title, date: "2030-03-14T00:00:00.000Z", startTime: "19:00", type: "COMEDY", posterImage: null, venue: { name: "Test Hall", city: "Pune" } },
  };
}

const BOOKINGS = [
  booking("e2e-b4-checkedin", "B4 Checked In Night", "2030-03-14T13:00:00.000Z"),
  booking("e2e-b4-open", "B4 Open Night", null),
  booking("e2e-b4-doorpaid", "B4 Paid At Door Night", null, { paymentMethod: "AT_ENTRY", entryPaidAt: "2030-03-14T13:05:00.000Z", usedAtDoor: true }),
  booking("e2e-b4-guestin", "B4 Guest In Night", null, { usedAtDoor: true }),
];

async function mockTickets(page: Page) {
  await page.route(/\/api\/bookings\/my\/?$/, (route) => route.fulfill({ json: BOOKINGS }));
  await page.route(/\/api\/companions\/mine/, (route) => route.fulfill({ json: { tags: [] } }));
}

function card(page: Page, title: string) {
  return page.locator(".afa-tickets-grid > div").filter({ hasText: title });
}

test("[B4] a checked-in ticket has no Cancel ticket button; an unused one keeps it", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await mockTickets(page);
  await page.goto("/tickets/");

  const open = card(page, "B4 Open Night");
  await expect(open, "the unused card").toBeVisible({ timeout: 20_000 });
  await expect(open.getByRole("button", { name: "Cancel ticket" }), "unused: Cancel").toBeVisible();

  const used = card(page, "B4 Checked In Night");
  await expect(used, "the checked-in card").toBeVisible();
  await expect(used.getByRole("button", { name: "Cancel ticket" }), "checked in: no Cancel").toHaveCount(0);
});

test("[Batch 2] paid at the door, or only a guest in: no Cancel ticket button", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await mockTickets(page);
  await page.goto("/tickets/");

  await expect(card(page, "B4 Open Night").getByRole("button", { name: "Cancel ticket" })).toBeVisible({ timeout: 20_000 });
  for (const title of ["B4 Paid At Door Night", "B4 Guest In Night"]) {
    const c = card(page, title);
    await expect(c, title).toBeVisible();
    await expect(c.getByRole("button", { name: "Cancel ticket" }), `${title}: no Cancel`).toHaveCount(0);
  }
});
