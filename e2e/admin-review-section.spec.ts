import type { Page, Route } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { ADMIN_AUTH_FILE } from "./helpers/temp-admin";
import { buildNeedsAction, adminNeedsActionSources } from "../src/lib/needs-action";
import type { AdminQueueCounts } from "../src/lib/admin-queue";

/**
 * 25 Dec 2026 (admin "Review" does nothing, items 1 and 3).
 *
 * Item 1 - "Needs your action: 3 approvals waiting", Review linked to
 * /dashboard/admin, the page the panel is on, so nothing happened. Each
 * admin line now links to its own section on /dashboard/admin/feedback
 * (#approvals, #genre-requests, #event-notes); the page unfolds that
 * section and scrolls it in below the header, also when the hash changes
 * while the page is already open.
 *
 * Item 3 - "Back to Dashboard" on admin Revenue went to the Feedback page;
 * it lands on the overview now.
 *
 * The spec owns its data (T8): /api/needs-action and the three admin list
 * APIs are mocked with page.route. The needs-action answer is built with
 * the app's own rules (buildNeedsAction + adminNeedsActionSources), so the
 * Review href under test is the real one. Runs at 390 and 1440.
 */

const NOTES = [
  { id: "e2e-note-1", title: "E2E Note Event One", specialNotes: "Bring your own mat.", date: "2027-01-10T00:00:00.000Z", organiser: { orgName: "E2E Org" } },
  { id: "e2e-note-2", title: "E2E Note Event Two", specialNotes: "Doors at 7.", date: "2027-01-11T00:00:00.000Z", organiser: { orgName: "E2E Org" } },
];
const OWNER = { id: "e2e-vo-1", createdAt: "2026-12-20T00:00:00.000Z", user: { name: "E2E Pending Owner", email: "pending-owner@example.invalid", createdAt: "2026-12-20T00:00:00.000Z", verifiedPhone: null } };
const COUNTS: AdminQueueCounts = { organisers: 0, venueOwners: 1, genreRequests: 0, eventNotes: NOTES.length };

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function mockAdminQueue(page: Page) {
  await page.route("**/api/needs-action**", (route) => {
    const r = buildNeedsAction(adminNeedsActionSources(COUNTS));
    return json(route, new URL(route.request().url()).searchParams.get("count") === "1" ? { count: r.count } : r);
  });
  await page.route("**/api/admin/approvals", (route) =>
    route.request().method() === "GET" ? json(route, { organisers: [], venueOwners: [OWNER] }) : route.abort(),
  );
  await page.route("**/api/admin/genre-requests", (route) => (route.request().method() === "GET" ? json(route, { pending: [] }) : route.abort()));
  await page.route("**/api/admin/event-notes", (route) => (route.request().method() === "GET" ? json(route, { pending: NOTES }) : route.abort()));
  await page.route("**/api/admin/feedback**", (route) => (route.request().method() === "GET" ? json(route, { items: [] }) : route.abort()));
}

/** The element is on screen and nothing (header, bar) covers its top edge. */
async function expectVisibleBelowHeader(page: Page, text: string) {
  const el = page.getByText(text, { exact: true }).first();
  await expect(el).toBeVisible();
  await expect
    .poll(async () =>
      el.evaluate((node) => {
        const r = node.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) return "off screen";
        const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + 2);
        return hit && (node === hit || node.contains(hit) || hit.contains(node)) ? "ok" : `covered by ${hit?.tagName}`;
      }),
    )
    .toBe("ok");
}

test.use({ storageState: ADMIN_AUTH_FILE });

test.describe("admin Review opens the right section", () => {
  test("from the overview: one line per kind, Review opens Event Notes with the first note below the header", async ({ page }) => {
    await mockAdminQueue(page);
    await page.goto("/dashboard/admin");
    const notes = page.locator('[data-afa-needs-action-item="ADMIN_EVENT_NOTES"]');
    await expect(notes).toContainText("2 event notes waiting");
    await expect(page.locator('[data-afa-needs-action-item="ADMIN_APPROVALS"]')).toContainText("1 approvals waiting");
    await expect(page.locator('[data-afa-needs-action-item="ADMIN_GENRE_REQUESTS"]')).toHaveCount(0);
    await notes.locator("[data-afa-needs-action-button]").click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/feedback\/?#event-notes$/);
    await expectVisibleBelowHeader(page, "E2E Note Event One");
  });

  test("from the overview: Review on approvals opens Pending Approvals with the waiting owner visible", async ({ page }) => {
    await mockAdminQueue(page);
    await page.goto("/dashboard/admin");
    await page.locator('[data-afa-needs-action-item="ADMIN_APPROVALS"] [data-afa-needs-action-button]').click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/feedback\/?#approvals$/);
    await expectVisibleBelowHeader(page, "E2E Pending Owner");
  });

  test("on the page itself: a folded section unfolds and scrolls in when the hash changes", async ({ page }) => {
    await mockAdminQueue(page);
    await page.goto("/dashboard/admin/feedback");
    await expect(page.getByText("E2E Note Event One", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Pending Event Notes/ }).click(); // fold it
    await expect(page.getByText("E2E Note Event One", { exact: true })).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => {
      window.location.hash = "#event-notes";
    });
    await expectVisibleBelowHeader(page, "E2E Note Event One");
  });

  test("opened directly with the hash (a push or a reload)", async ({ page }) => {
    await mockAdminQueue(page);
    await page.goto("/dashboard/admin/feedback#event-notes");
    await expectVisibleBelowHeader(page, "E2E Note Event One");
  });
});

test.describe("Back to Dashboard", () => {
  test("admin Revenue: Back to Dashboard lands on the overview", async ({ page }) => {
    await page.goto("/dashboard/admin/revenue");
    const back = page.locator("[data-afa-backlink]", { hasText: "Back to Dashboard" });
    await expect(back).toHaveAttribute("href", /^\/dashboard\/admin\/?$/);
    // The link is lg:hidden on purpose: at desktop the sidebar is the way
    // back, so there the sidebar's Overview link must work instead.
    const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
    if (desktop) {
      await expect(back).toBeHidden();
      const overview = page.locator('[data-afa-dashboard-sidebar] [data-afa-role-section="admin"] a', { hasText: "Overview" });
      await expect(overview).toHaveAttribute("href", /^\/dashboard\/admin\/?$/);
      await expect(overview).toBeVisible();
      await overview.click();
    } else {
      await expect(back).toBeVisible();
      await back.click();
    }
    await expect(page).toHaveURL(/\/dashboard\/admin\/?$/);
  });

  test("admin Users and Artists point at the overview too", async ({ page }) => {
    for (const path of ["/dashboard/admin/users", "/dashboard/admin/artists"]) {
      await page.goto(path);
      await expect(page.locator("[data-afa-backlink]", { hasText: "Back to Dashboard" }), path).toHaveAttribute("href", /^\/dashboard\/admin\/?$/);
    }
  });
});
