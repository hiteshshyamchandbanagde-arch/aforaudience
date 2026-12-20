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
 * gets one PENDING booking built from his real one (event 20:00–23:00,
 * 100 seats; venue HOURLY ₹2,500, capacity 80), and the browser's copy
 * of /api/venue-owners/me says whether he has UPI. Nothing is clicked
 * that writes. At 390 and 1440.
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
  await expect(card.locator("[data-afa-pending-line]")).toHaveText("27 Dec 2026 · 20:00–23:00 · 3 hr × ₹2,500 = ₹7,500");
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
  await expect(primary).toHaveAttribute("data-afa-accept-cash-only", "");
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
