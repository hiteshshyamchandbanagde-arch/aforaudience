import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B9 (23 Dec 2026) - public pages after the 21:20 phone test.
 *
 *  B9-2  An event that lost its venue (API: venue null, venueLost true) vanished
 *        from its city list: /events filtered on e.venue?.city. The API now
 *        sends the city separately and the list keeps the event under it with
 *        "Venue change in progress", never the old venue's name.
 *  B9-3  The home card for that event said "VENUE TBD".
 *  B9-4  "All Cities" is the first row of the header city picker.
 *
 * Every response is routed (T8): /api/events, /api/venues/cities and
 * /api/user/location are answered by the test, and the picker's save
 * (POST /api/user/location) is answered too, so no persona or QA row is
 * touched. Guest. At 390 and 1440.
 */

const CITY = "Pune";
const OTHER = "Mumbai";
const LOST_TITLE = "B9 Venue Lost Fixture Show";
const OLD_VENUE = "B9 Cancelled Venue Hall";

function inDays(n: number): string {
  const d = new Date(Date.now() + n * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

const lostEvent = {
  id: "b9-fixture-lost",
  title: LOST_TITLE,
  description: "Routed fixture",
  type: "OPEN_MIC",
  date: inDays(3),
  startTime: "19:00",
  isFree: false,
  ticketPrice: 300,
  totalSeats: 200,
  availableSeats: 197,
  venue: null,
  venueLost: true,
  city: CITY,
  posterImage: null,
  lineup: [],
};

const cities = [
  { city: CITY, country: "IN", label: CITY, lat: 18.52, lng: 73.85 },
  { city: OTHER, country: "IN", label: OTHER, lat: 19.07, lng: 72.87 },
];

async function routeData(page: Page, savedCity: string | null) {
  await page.route("**/api/venues/cities**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cities }) }),
  );
  await page.route("**/api/user/location**", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { city: string };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, city: body.city, lat: null, lng: null, country: null }) });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ city: savedCity, lat: null, lng: null, country: savedCity ? "IN" : null, saved: savedCity !== null, source: savedCity ? "manual" : "none" }),
    });
  });
  await page.route(
    (url) => /^\/api\/events\/?$/.test(url.pathname),
    (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([lostEvent]) }),
  );
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test("[B9-2] a venue-lost event stays in its city list with 'Venue change in progress', never the old venue", async ({ page }) => {
  await routeData(page, CITY);
  await page.goto("/events/");

  const card = page.getByRole("link").filter({ hasText: LOST_TITLE }).first();
  await expect(card, "the venue-lost event is still listed under its city").toBeVisible({ timeout: 20_000 });
  await expect(card).toContainText("Venue change in progress");
  await expect(page.getByText(OLD_VENUE)).toHaveCount(0);
  await expect(page.getByText(`No shows in ${CITY} yet`)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("b9-2-events-city.png"), fullPage: false });
});

test("[B9-3] the home card of a venue-lost event says 'Venue change in progress', not 'Venue TBD'", async ({ page }) => {
  await routeData(page, null);
  await page.goto("/");

  const tile = page.getByRole("link").filter({ hasText: LOST_TITLE }).first();
  await expect(tile).toBeVisible({ timeout: 20_000 });
  await expect(tile).toContainText(/Venue change in progress/i);
  await expect(tile).not.toContainText(/Venue TBD/i);
  await page.screenshot({ path: test.info().outputPath("b9-3-home-card.png"), fullPage: false });
});

const ACCOUNT_MENU = 'button[aria-haspopup="menu"]:not([data-nextjs-dev-tools-button])';

test("[B9-4] 'All Cities' is the first row of the header city picker and is saved like a city", async ({ page, isMobile }) => {
  await routeData(page, CITY);
  await page.goto("/events/");

  const scope = isMobile ? page.getByRole("banner") : page.getByRole("menu");
  if (!isMobile) {
    await expect(async () => {
      if (!(await scope.isVisible())) await page.locator(ACCOUNT_MENU).click();
      await expect(scope).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
  }
  const search = scope.getByPlaceholder("Search city...");
  await expect(async () => {
    if (!(await search.isVisible())) await scope.getByRole("button", { name: /▾/ }).click();
    await expect(search).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });

  const all = scope.getByTestId("city-all");
  await expect(all).toBeVisible({ timeout: 15_000 });
  await expect(all).toHaveText("All Cities");
  // First entry: above every city row.
  const allBox = await all.boundingBox();
  const cityBox = await scope.getByRole("button", { name: CITY, exact: true }).boundingBox();
  expect(allBox && cityBox && allBox.y < cityBox.y, "All Cities sits above the first city").toBeTruthy();

  const saved = page.waitForRequest((r) => r.url().includes("/api/user/location") && r.method() === "POST");
  await all.click();
  const req = await saved;
  expect((req.postDataJSON() as { city: string }).city).toBe("All Cities");
});
