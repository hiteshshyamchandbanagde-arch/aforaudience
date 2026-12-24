import type { Response, Route } from "@playwright/test";
import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2610-002 - the artist's Browse Events page had the two faults
 * /events had before #717: the "All Cities" load and the auto-applied
 * city's load raced (whichever answered last won, so the list could show
 * every city under a one-city filter), and a failed load fell through to
 * "No published events yet" with the error only in a toast.
 *
 * The slow and failed loads are made here by holding or failing the
 * browser's /api/events request. As Hrithik; nothing is written.
 */

test.use({ storageState: authFile("hrithik") });

const NONE_PUBLISHED = "No published events yet";
const STALE_TITLE = "E2E stale All Cities load";

/** The events list call itself, not /api/events/<id> or /api/events/saved. */
function isEventsList(url: URL) {
  return /^\/api\/events\/?$/.test(url.pathname);
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test("[BUG-2610-002] a failed load shows an error with Retry, never 'No published events yet'; Retry loads the events", async ({ page }) => {
  // BUG-2612-012 - this test was flaky in CI: the artist's saved city
  // (/api/user/location) could land at any moment and start a load of its
  // own, re-rendering the alert under the Retry click. The location call
  // is now held until Retry's load has answered and then released, so the
  // late auto-apply always happens, always in the same place, and every
  // step waits for the response it depends on (no fixed sleeps).
  const citiesRes = await page.request.get("/api/venues/cities");
  const { cities } = (await citiesRes.json()) as { cities: { city: string }[] };
  expect(cities.length, "QA has at least one city with an approved venue").toBeGreaterThan(0);
  const city = cities[0].city;

  let releaseLocation: () => void = () => {};
  const locationReleased = new Promise<void>((resolve) => (releaseLocation = resolve));
  let locationAsked: () => void = () => {};
  const locationAskedOnce = new Promise<void>((resolve) => (locationAsked = resolve));
  await page.route("**/api/user/location**", async (route) => {
    locationAsked();
    await locationReleased;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ city }) });
  });
  await page.route(isEventsList, (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"test"}' }));
  await gotoDashboard(page, "/dashboard/artist/events");

  const alert = page.getByRole("alert").filter({ hasText: "Couldn't load events" });
  await expect(alert).toBeVisible();
  await expect(page.getByText(NONE_PUBLISHED)).toHaveCount(0);
  // The page has asked for the saved city (held), so nothing else is in flight.
  await locationAskedOnce;

  await page.unroute(isEventsList);
  // The page asks for /api/events, which answers 308 to /api/events/
  // (trailingSlash). Wait for the final answer, not the redirect: the 308
  // is never ok(), and it is not the load's result.
  const isListResponse = (cityParam: string | null) => (res: Response) => {
    const url = new URL(res.url());
    const isRedirect = res.status() >= 300 && res.status() < 400;
    return isEventsList(url) && !isRedirect && res.request().method() === "GET" && url.searchParams.get("city") === cityParam;
  };
  const retryLoad = page.waitForResponse(isListResponse(null));
  await alert.getByRole("button", { name: "Retry" }).click();
  expect((await retryLoad).ok(), "Retry's All Cities load answered").toBe(true);
  await expect(alert).toHaveCount(0);
  // The page title by its hook: "Browse Events" follows the UI language (GEN-2610-007).
  await expect(page.getByRole("main").locator("h1[data-afa-page-title]")).toBeVisible();

  // Now the saved city answers, late: the filter moves to it and loads it, with no error.
  const cityLoad = page.waitForResponse(isListResponse(city));
  releaseLocation();
  expect((await cityLoad).ok(), `the ${city} load answered`).toBe(true);
  await expect(page.getByRole("main").getByRole("combobox")).toHaveValue(city);
  await expect(page.getByRole("main").locator("h1[data-afa-page-title]")).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test("[BUG-2610-002] an All Cities load that answers after the city's load never replaces the city's list", async ({ page }) => {
  const citiesRes = await page.request.get("/api/venues/cities");
  const { cities } = (await citiesRes.json()) as { cities: { city: string }[] };
  expect(cities.length, "QA has at least one city with an approved venue").toBeGreaterThan(0);
  const city = cities[0].city;

  // Hold the All Cities load; let the city's own load through.
  const held: Route[] = [];
  let allCitiesAsked: () => void = () => {};
  const allCitiesAskedOnce = new Promise<void>((resolve) => (allCitiesAsked = resolve));
  await page.route(isEventsList, (route) => {
    if (new URL(route.request().url()).searchParams.has("city")) return route.continue();
    held.push(route);
    allCitiesAsked();
  });
  // The artist's location resolves to a real city, so the page narrows to
  // it - answered only once the All Cities load is out, so the two loads
  // always overlap (as they do on a real visit) instead of the city
  // sometimes being known before the first load starts.
  await page.route("**/api/user/location**", async (route) => {
    await allCitiesAskedOnce;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ city }) });
  });

  await page.goto("/dashboard/artist/events");
  await expect.poll(() => held.length, { message: "the page asked for the All Cities list" }).toBeGreaterThan(0);
  await expect(page.getByRole("main").getByRole("combobox")).toHaveValue(city, { timeout: 30_000 });

  // Now the superseded All Cities load answers, last, with an event of its own.
  const stale = [
    {
      id: "e2e-stale-load",
      title: STALE_TITLE,
      description: "",
      type: "COMEDY",
      date: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      startTime: "19:00",
      isFree: true,
      ticketPrice: null,
      ticketTiers: [],
      defaultCompensationType: "FREE",
      defaultFeeAmount: null,
      defaultBuyInAmount: null,
      maxPerformers: null,
      lineup: [],
      venue: { name: "Nowhere", city: "Elsewhere" },
    },
  ];
  await Promise.all(
    held.map((route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(stale) }).catch(() => {})
    )
  );
  // Nothing to wait for on the fixed page (that request was aborted), so
  // give a late response the time it would need to render.
  await page.waitForTimeout(1_500);
  await expect(page.getByText(STALE_TITLE)).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("combobox")).toHaveValue(city);
});

test("[P0 24 Dec part 2] GET /api/events still sends the fee and buy-in terms, never the rejection reason", async ({ page }) => {
  // The real list: every event carries the published terms (null when the
  // event has none), never the organiser-only rejection reason. Keys only.
  const listRes = await page.request.get("/api/events");
  expect(listRes.ok(), "GET /api/events answered").toBe(true);
  const list = (await listRes.json()) as Record<string, unknown>[];
  for (const e of list) {
    expect(Object.keys(e), `event ${e.id} keeps defaultFeeAmount`).toContain("defaultFeeAmount");
    expect(Object.keys(e), `event ${e.id} keeps defaultBuyInAmount`).toContain("defaultBuyInAmount");
    expect(Object.keys(e), `event ${e.id} has no specialNotesRejectionReason`).not.toContain("specialNotesRejectionReason");
  }
});

test("[P0 24 Dec part 2] Find Gigs shows the real fee for a PAID event and the buy-in for a BUY_IN event", async ({ page }) => {
  // One PAID and one BUY_IN event from mocked data (no QA rows needed).
  const base = {
    description: "",
    type: "COMEDY",
    date: new Date(Date.now() + 9 * 86_400_000).toISOString(),
    startTime: "20:00",
    isFree: true,
    ticketPrice: null,
    ticketTiers: [],
    maxPerformers: null,
    lineup: [],
    filledSlots: 0,
    venue: { name: "E2E Hall", city: "E2E City" },
  };
  const mocked = [
    { ...base, id: "e2e-fee-paid", title: "E2E paid gig", defaultCompensationType: "PAID", defaultFeeAmount: 2500, defaultBuyInAmount: null },
    { ...base, id: "e2e-fee-buyin", title: "E2E buy-in gig", defaultCompensationType: "BUY_IN", defaultFeeAmount: null, defaultBuyInAmount: 400 },
  ];
  await page.route("**/api/user/location**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route(isEventsList, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mocked) }));
  await gotoDashboard(page, "/dashboard/artist/events");

  const paid = page.locator('[data-afa-browse-event="e2e-fee-paid"] [data-afa-compensation="PAID"]');
  const buyIn = page.locator('[data-afa-browse-event="e2e-fee-buyin"] [data-afa-compensation="BUY_IN"]');
  await expect(paid).toContainText("₹2,500");
  await expect(buyIn).toContainText("₹400");
  await expect(paid).not.toContainText("—");
  await expect(buyIn).not.toContainText("—");
  await page.screenshot({ path: test.info().outputPath("find-gigs-fee-terms.png"), fullPage: false });
});
