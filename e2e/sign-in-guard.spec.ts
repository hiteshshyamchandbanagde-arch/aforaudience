import type { Page, Route } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { ADMIN_AUTH_FILE } from "./helpers/temp-admin";

/**
 * Batch 4 A1 item 2 (25 Dec 2026) - tapping a notification showed /login
 * although the person was signed in (header said SIGN OUT). next-auth
 * re-reads the session when the app comes back to the screen; when that
 * one request fails, useSession says "unauthenticated" and every signed-in
 * page used to push to /login. The shared guard (src/lib/sign-in-guard.ts)
 * asks /api/auth/session again: only a clear "no session" goes to /login,
 * with the page as `next`; no answer keeps the page with
 * "No connection, try again".
 *
 * Reproduction: signed in on /profile and on the notes page, ONE
 * /api/auth/session request fails on visibilitychange or on the load a
 * service worker client.navigate makes. On origin/qa these land on /login.
 *
 * The spec owns its data (T8): it only reads the temp admin's session and
 * mocks the admin list APIs; nothing is written. Runs at 390 and 1440.
 */

const NOTES = [
  { id: "e2e-guard-note-1", title: "E2E Guard Note Event", specialNotes: "Doors at 7.", date: "2027-01-10T00:00:00.000Z", organiser: { orgName: "E2E Org" } },
];
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

async function mockAdminLists(page: Page) {
  await page.route("**/api/needs-action**", (route) => json(route, { count: 0, items: [] }));
  await page.route("**/api/admin/approvals", (route) => (route.request().method() === "GET" ? json(route, { organisers: [], venueOwners: [] }) : route.abort()));
  await page.route("**/api/admin/genre-requests", (route) => (route.request().method() === "GET" ? json(route, { pending: [] }) : route.abort()));
  await page.route("**/api/admin/event-notes", (route) => (route.request().method() === "GET" ? json(route, { pending: NOTES }) : route.abort()));
  await page.route("**/api/admin/feedback**", (route) => (route.request().method() === "GET" ? json(route, { items: [] }) : route.abort()));
}

/** Fails the next `count` session requests (no response at all), then lets them through. */
async function failSessionRequests(page: Page, count: number) {
  let left = count;
  const seen = { failed: 0, passed: 0 };
  await page.route("**/api/auth/session**", (route) => {
    if (left > 0) {
      left--;
      seen.failed++;
      return route.abort("internetdisconnected");
    }
    seen.passed++;
    return route.continue();
  });
  return seen;
}

/** What happens when an installed app comes back to the screen. */
async function comeBackToScreen(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

/** Stays on `path` (no /login) for the whole guard window. */
async function expectStaysOn(page: Page, path: RegExp) {
  for (let i = 0; i < 8; i++) {
    await expect(page).toHaveURL(path);
    await expect(page).not.toHaveURL(/\/login/);
    await page.waitForTimeout(500);
  }
}

/** The header has no "Sign in" link (its signed-out state) at either size. */
async function expectHeaderSignedIn(page: Page) {
  // The phone's top bar is a <header>; the computer's is a <nav> (SiteNav).
  await expect(page.locator("header, nav").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^sign in$/i })).toHaveCount(0);
}

test.describe("signed in", () => {
  test.use({ storageState: ADMIN_AUTH_FILE });

  test("[B4-A1] /profile: one failed session request on coming back to the screen keeps the page and the header signed in", async ({ page }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/profile\/?$/);
    await expectHeaderSignedIn(page);

    const seen = await failSessionRequests(page, 1);
    await comeBackToScreen(page);
    await expect.poll(() => seen.failed).toBe(1);
    await expectStaysOn(page, /\/profile\/?$/);
    await expect.poll(() => seen.passed).toBeGreaterThan(0);
    await expectHeaderSignedIn(page);
    await expect(page.getByTestId("session-check-bar")).toHaveCount(0);
  });

  test("[B4-A1] notes page: the load a notification makes, with its session request failing, opens Event notes", async ({ page }) => {
    await mockAdminLists(page);
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/profile\/?$/);
    // Like the service worker's client.navigate(url): a full load of the
    // push's URL, hash included, and the first session request fails.
    await failSessionRequests(page, 1);
    await page.evaluate(() => window.location.assign("/dashboard/admin/feedback#event-notes"));
    await expectStaysOn(page, /\/dashboard\/admin\/feedback\/?#event-notes$/);
    await expect(page.getByText("E2E Guard Note Event", { exact: true }).first()).toBeVisible();
  });

  test("[B4-A1] no answer at all: stays on the page with No connection, try again; tapping it once the network is back clears it", async ({ page }) => {
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/profile\/?$/);
    await failSessionRequests(page, 100);
    await comeBackToScreen(page);
    const bar = page.getByTestId("session-check-bar");
    await expect(bar).toBeVisible({ timeout: 15_000 });
    await expect(bar).toHaveText("No connection, try again");
    await expect(page).toHaveURL(/\/profile\/?$/);

    await page.unroute("**/api/auth/session**");
    await bar.click();
    await expect(bar).toHaveCount(0);
    await expect(page).toHaveURL(/\/profile\/?$/);
  });

  test("[B4-A1] /login while signed in goes on to next (own-site only)", async ({ page }) => {
    await page.goto("/login?next=%2Fprofile");
    await expect(page).toHaveURL(/\/profile\/?$/);
    await page.goto("/login?next=%2F%2Fexample.com");
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/?$/);
  });
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("[B4-A1] a real sign-out still goes to /login, with the page as next", async ({ page }) => {
    await page.goto("/dashboard/admin/feedback#event-notes");
    await expect(page).toHaveURL(/\/login\/?\?next=%2Fdashboard%2Fadmin%2Ffeedback(%2F)?%23event-notes$/);
    await expect(page.getByPlaceholder(/your password/i)).toBeVisible();
  });
});
