import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * GEN-2612-010 (22 Dec 2026) - venue rental rates are for organisers only.
 *
 *  - Logged out and Audience (Atul): the venue page shows the approved note
 *    and "Become an organiser" (logged out -> /login?role=organiser, Atul ->
 *    /profile?role=organiser), no rental block, and the rate never reaches
 *    the browser: no rate summary in the HTML/RSC payload and the public
 *    venue API returns hourlyRate/dailyRate as null.
 *  - Approved Organiser (Omkar): "From ₹…/hr", "From ₹…/day" or "Rate on
 *    request", and "Request this venue" opens event create with the venue
 *    preselected.
 *
 * Reads only. The approved venue comes from the public list (registry check
 * "venue-cities" guarantees one). 390 and 1440 (one project each).
 */

const RATE_TEXT = /^(From ₹[\d,]+\/(hr|day)|Rate on request)$/;
const NOTE = "Planning a show here? Rental rates are shared with organisers on AforAudience.";

async function firstVenueId(request: import("@playwright/test").APIRequestContext): Promise<string> {
  const res = await request.get("/api/venues/");
  expect(res.status()).toBe(200);
  const venues = (await res.json()) as { id: string; hourlyRate: number | null; dailyRate: number | null; dayRates?: unknown[] }[];
  expect(venues.length, "an approved venue on QA").toBeGreaterThan(0);
  return venues[0].id;
}

test.describe("logged out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("guest sees the organiser note, no rate in the page or the API", async ({ page, request, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const id = await firstVenueId(request);
    // Public list and detail API: rental numbers blanked for guests.
    const list = (await (await request.get("/api/venues/")).json()) as { hourlyRate: unknown; dailyRate: unknown; dayRates?: unknown[] }[];
    for (const v of list) {
      expect(v.hourlyRate).toBeNull();
      expect(v.dailyRate).toBeNull();
      expect(v.dayRates ?? []).toEqual([]);
    }
    const one = await (await request.get(`/api/venues/${id}/`)).json();
    expect(one.hourlyRate).toBeNull();
    expect(one.dailyRate).toBeNull();

    const html = await (await request.get(`/venues/${id}/`)).text();
    expect(html).toContain('\\"rateAccess\\":\\"guest\\"');
    expect(html).not.toMatch(/\\"rate\\":\{/);
    expect(html).not.toContain("hourlyRate");
    expect(html).not.toContain("dailyRate");

    await page.goto(`/venues/${id}/`);
    const note = page.getByTestId("venue-rental-note");
    await expect(note).toContainText(NOTE);
    await expect(page.getByTestId("venue-become-organiser")).toHaveAttribute("href", "/login/?role=organiser");
    await expect(page.getByTestId("venue-rental-rate")).toHaveCount(0);
    await expect(note).not.toContainText("₹");
    await page.screenshot({ path: `test-results/venue-rates-guest-${isMobile ? 390 : 1440}.png`, fullPage: true });
  });
});

test.describe("audience", () => {
  test.use({ storageState: authFile("atul") });

  test("audience sees the note and the Profile application link", async ({ page, request, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const id = await firstVenueId(request);
    await page.goto(`/venues/${id}/`);
    await expect(page.getByTestId("venue-rental-note")).toContainText(NOTE);
    await expect(page.getByTestId("venue-rental-note")).not.toContainText("₹");
    await expect(page.getByTestId("venue-become-organiser")).toHaveAttribute("href", "/profile/?role=organiser");
    await expect(page.getByTestId("venue-rental-rate")).toHaveCount(0);
    await expect(page.getByTestId("venue-request-button")).toHaveCount(0);
  });
});

test.describe("organiser", () => {
  test.use({ storageState: authFile("omkar") });

  test("organiser sees the rate and Request this venue preselects it", async ({ page, request, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const id = await firstVenueId(request);
    await page.goto(`/venues/${id}/`);
    const block = page.getByTestId("venue-rental-rate");
    await expect(block).toBeVisible();
    await expect(block.locator("p").nth(1)).toHaveText(RATE_TEXT);
    await expect(page.getByTestId("venue-rental-note")).toHaveCount(0);
    await page.screenshot({ path: `test-results/venue-rates-organiser-${isMobile ? 390 : 1440}.png`, fullPage: true });

    const button = page.getByTestId("venue-request-button");
    await expect(button).toHaveAttribute("href", `/dashboard/organiser/events/create/?venueId=${id}`);
    await button.click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/organiser/events/create/\\?venueId=${id}`));
    await expect(page.locator("select[data-afa-venue-select]")).toHaveValue(id, { timeout: 20_000 });
  });
});
