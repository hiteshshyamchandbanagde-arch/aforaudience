import { test, expect, gotoDashboard, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-052 - organiser Sales "By event" at 390: the COLLECTED and
 * TICKETS headers overlapped and event names wrapped; "Revenue over time"
 * with ₹0 collected drew a lone bar with no axis or value.
 *
 * As Omkar, with the browser's copy of the sales API given fixed figures
 * (page.route; QA data untouched, read-only):
 * 390 - stacked cards (name, then Collected · Due at entry · Tickets ·
 * Bookings as label/value pairs), the table header is not shown, nothing
 * scrolls sideways; ₹0 online shows "No online revenue yet — ₹400 due at
 * entry" and no bars.
 * 1440 - the table (header + rows) as before, no cards; with online
 * revenue the bars carry their values.
 */

test.use({ storageState: authFile("omkar") });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("afa-locale", "en");
    } catch {}
  });
  await page.route(/\/api\/users\/me\/?(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const body = (await res.json().catch(() => null)) as { user?: Record<string, unknown> } | null;
    if (!body?.user) return route.fulfill({ response: res });
    body.user = { ...body.user, preferredLocale: null };
    await route.fulfill({ response: res, json: body });
  });
});

const EVENTS = [
  { id: "e2e-bug2612052-a", title: "Sunday unplugged evening with Radhe and friends at the terrace", status: "PUBLISHED", totalSeats: 60, revenue: 400, collected: 0, dueAtEntry: 400, noShow: 0, ticketsSold: 2, bookings: 1 },
  { id: "e2e-bug2612052-b", title: "Open mic", status: "PUBLISHED", totalSeats: 40, revenue: 0, collected: 0, dueAtEntry: 0, noShow: 0, ticketsSold: 0, bookings: 0 },
];

async function mock(page: import("@playwright/test").Page, timeline: { date: string; revenue: number }[]) {
  await page.route("**/api/organisers/sales-overview**", async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as Record<string, unknown>;
    body.totals = { ...(body.totals as object), grossRevenue: 400, collected: 0, dueAtEntry: 400, noShow: 0, expectedTotal: 400, hasAtEntry: true, ticketsSold: 2, eventsCount: 2, confirmedBookingsCount: 1 };
    body.events = EVENTS;
    body.timeline = timeline;
    await route.fulfill({ response: res, json: body });
  });
}

const today = new Date().toISOString().slice(0, 10);

test("[BUG-2612-052] By event readable on phone; ₹0 chart shows an empty state", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await mock(page, [{ date: today, revenue: 0 }]);
  await gotoDashboard(page, "/dashboard/organiser/sales/");
  await hideFloatingOverlays(page);

  await expect(page.getByTestId("sales-chart-empty")).toHaveText("No online revenue yet — ₹400 due at entry");
  await expect(page.getByTestId("sales-axis-bar")).toHaveCount(0);

  const cards = page.getByTestId("sales-by-event-card");
  const head = page.getByTestId("sales-by-event-head");
  if (isMobile) {
    await expect(head).toBeHidden();
    await expect(cards.first()).toBeVisible();
    await expect(cards).toHaveCount(2);
    const first = cards.nth(0);
    await expect(first).toContainText(EVENTS[0].title);
    for (const label of ["Collected", "Due at entry", "Tickets", "Bookings"]) {
      await expect(first.locator("dt", { hasText: label })).toBeVisible();
    }
    await expect(first.locator("dd")).toHaveText(["₹0", "₹400", "2 / 60", "1"]);
    // Label/value pairs never overlap each other.
    const boxes = await first.locator("dt").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        expect(overlap, `labels ${i} and ${j} overlap`).toBe(false);
      }
  } else {
    await expect(head).toBeVisible();
    await expect(cards.first()).toBeHidden();
    await expect(page.getByTestId("sales-by-event-row")).toHaveCount(2);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
});

test("[BUG-2612-052] with online revenue the chart bars carry their values", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await mock(page, [{ date: today, revenue: 750 }]);
  await gotoDashboard(page, "/dashboard/organiser/sales/");
  await expect(page.getByTestId("sales-axis-bar")).toHaveCount(1);
  await expect(page.getByTestId("sales-axis-value")).toHaveText("₹750");
  await expect(page.getByTestId("sales-chart-empty")).toHaveCount(0);
});
