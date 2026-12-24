import type { Page, Route } from "@playwright/test";
import { test, expect, gotoDashboard, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { expectIsolatedShot } from "./helpers/isolated-shot";

/**
 * B5 (23 Dec 2026) - "Needs your action" at the top of every Overview.
 *
 * The panel's data is mocked with page.route (the spec owns its data, T8):
 * a fixed list covering an organiser, a venue owner and an audience item
 * (Omkar holds several roles, so he sees all of them), one "waiting" item,
 * and the empty state. One check reads the real API (no writes) for its
 * shape only. Runs at 390 and 1440 (useRuleViewport).
 */

// Fixed dates (the panel shows what the API sends; the API drops passed
// deadlines): the deadline text, and so the screenshot, never changes.
const SOON = "2099-01-10T08:30:00.000Z";
const LATER = "2099-01-12T08:30:00.000Z";

const FULL = {
  action: [
    { key: "AUDIENCE_FINISH_PAYMENT:b1", kind: "AUDIENCE_FINISH_PAYMENT", eventId: "e1", eventTitle: "Spec Night", deadline: SOON, amount: 300, count: null, href: "/tickets" },
    { key: "ORG_PAY_VENUE:vb1", kind: "ORG_PAY_VENUE", eventId: "e2", eventTitle: "Spec Show", deadline: LATER, amount: 5000, count: null, href: "/dashboard/venue-requests/#booking-vb1" },
    { key: "ORG_REVIEW_APPLICATIONS:e3", kind: "ORG_REVIEW_APPLICATIONS", eventId: "e3", eventTitle: "Spec Mic", deadline: null, amount: null, count: 2, href: "/dashboard/organiser/events/e3#applications" },
  ],
  waiting: [
    { key: "ORG_WAITING_VENUE:vb2", kind: "ORG_WAITING_VENUE", eventId: "e4", eventTitle: "Spec Gig", deadline: null, amount: null, count: null, href: "/dashboard/organiser/events/e4" },
  ],
  count: 3,
};
const EMPTY = { action: [], waiting: [], count: 0 };

async function mockNeedsAction(page: Page, body: typeof FULL | typeof EMPTY) {
  await page.route("**/api/needs-action**", (route: Route) => {
    const url = new URL(route.request().url());
    const json = url.searchParams.get("count") === "1" ? { count: body.count } : body;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(json) });
  });
}

test.use({ storageState: authFile("omkar") });

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("[B5] Needs your action", () => {
  test("lists items nearest deadline first, one button each, then Waiting on others", async ({ page, isMobile }) => {
    await mockNeedsAction(page, FULL);
    await gotoDashboard(page, "/dashboard/organiser/");
    const panel = page.locator("[data-afa-needs-action]");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { level: 2 })).toContainText("Needs your action");
    await expect(panel.locator("[data-afa-needs-action-count]")).toHaveText("(3)");

    const items = panel.locator(":scope > div > ul > li[data-afa-needs-action-item]");
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toHaveAttribute("data-afa-needs-action-item", "AUDIENCE_FINISH_PAYMENT");
    await expect(items.nth(0)).toContainText("Finish payment of ₹300");
    await expect(items.nth(0)).toContainText("Spec Night");
    await expect(items.nth(0).locator("[data-afa-needs-action-deadline]")).toBeVisible();
    await expect(items.nth(1)).toContainText("Venue accepted: pay ₹5,000");
    await expect(items.nth(2)).toContainText("2 artist applications to review");
    for (let i = 0; i < 3; i++) await expect(items.nth(i).locator("a[data-afa-needs-action-button]")).toHaveCount(1);
    await expect(items.nth(1).locator("a[data-afa-needs-action-button]")).toHaveAttribute("href", "/dashboard/venue-requests/#booking-vb1");

    const waiting = panel.locator("[data-afa-needs-action-waiting]");
    await expect(waiting).toContainText("Waiting on others");
    await expect(waiting.locator("li")).toHaveCount(1);
    await expect(waiting).toContainText("Venue request sent, waiting for the owner");

    // Fits the screen: no sideways scroll at 390.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    if (!isMobile) {
      // The menu badge next to Dashboard (the Overview) shows the count.
      // Omkar's account role is Organiser, so his Dashboard is /dashboard/organiser.
      await expect(page.locator('aside [data-afa-sidebar-badge="/dashboard/organiser"]')).toHaveText("3");
    }

    await hideFloatingOverlays(page);
    // FIX-4 (24 Dec): shoot an isolated clone; the panel's place on the page moved
    // the grey text antialiasing by a hair (run 51409588604). Checks above stay on the real panel.
    await expectIsolatedShot(panel, `needs-action-list-${isMobile ? 390 : 1440}.png`, { animations: "disabled" });
  });

  test("empty state reads You're all caught up.", async ({ page, isMobile }) => {
    await mockNeedsAction(page, EMPTY);
    await gotoDashboard(page, "/dashboard/organiser/");
    const panel = page.locator("[data-afa-needs-action]");
    await expect(panel.locator("[data-afa-needs-action-empty]")).toHaveText("You're all caught up.");
    await expect(panel.locator("[data-afa-needs-action-count]")).toHaveCount(0);
    await expect(panel.locator("[data-afa-needs-action-waiting]")).toHaveCount(0);
    await hideFloatingOverlays(page);
    // FIX-4 (24 Dec): shoot an isolated clone; the panel's place on the page moved
    // the grey text antialiasing by a hair (run 51409588604). Checks above stay on the real panel.
    await expectIsolatedShot(panel, `needs-action-empty-${isMobile ? 390 : 1440}.png`, { animations: "disabled" });
  });

  test("shows on the venue Overview too (several roles, one list)", async ({ page }) => {
    await mockNeedsAction(page, FULL);
    await gotoDashboard(page, "/dashboard/venue/");
    await expect(page.locator("[data-afa-needs-action] li[data-afa-needs-action-item]")).toHaveCount(4);
  });

  test("real API: signed-in user gets both lists, a count, and one in-app link per item", async ({ page }) => {
    const res = await page.request.get("/api/needs-action");
    expect(res.ok()).toBe(true);
    const body = (await res.json()) as typeof FULL;
    expect(Array.isArray(body.action)).toBe(true);
    expect(Array.isArray(body.waiting)).toBe(true);
    expect(body.count).toBe(body.action.length);
    for (const i of [...body.action, ...body.waiting]) expect(i.href.startsWith("/")).toBe(true);
    const deadlines = body.action.map((i) => i.deadline).filter((d): d is string => !!d).map((d) => new Date(d).getTime());
    expect([...deadlines].sort((a, b) => a - b)).toEqual(deadlines);
    const c = await page.request.get("/api/needs-action?count=1");
    expect(((await c.json()) as { count: number }).count).toBe(body.count);
  });
});
