import { test, expect, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { expectIsolatedShot } from "./helpers/isolated-shot";
import { JAIPUR_EVENT_TITLE, openArtistEventsAllCities } from "./helpers/events";

/**
 * Batch 4 part B item 3 (25 Dec 2026): applying to a show that overlaps one
 * the artist is already booked for opens one step, "You already have a show
 * at this time", with that show's name and time and two time fields in the
 * order of the evening ("I leave {earlier show} at", "I arrive at {later
 * show} at"), "30 minutes to travel" and "We ask the organiser of {booked
 * show}. No answer in 24 hours means no." Times that don't fit are refused
 * in the form (no request goes out); good times are sent as overlapTimes.
 *
 * T8: POST /api/applications is mocked with page.route (first answer the
 * 409 ARTIST_OVERLAP_TIMES the server gives, then 201 PENDING), so nothing
 * is written. The booked show here is made up by the mock; only Hrithik's
 * Browse Events page and its Jaipur card come from QA.
 */

test.use({ storageState: authFile("hrithik") });

const BOOKED = { performanceId: "e2e-overlap-perf", title: "E2E Booked Show", date: "2027-01-30T00:00:00.000Z", startTime: "18:00", endTime: "20:00" };
const NEW_SHOW = { title: JAIPUR_EVENT_TITLE, date: "2027-01-30T00:00:00.000Z", startTime: "19:00", endTime: "21:00" };

test("[B4-B item 3] overlapping show: two-times step in evening order, checks, sends the times", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const posts: Array<Record<string, unknown>> = [];
  await page.route("**/api/applications", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    posts.push(body);
    if (!body.overlapTimes) {
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "You already have a show at this time", code: "ARTIST_OVERLAP_TIMES", newShow: NEW_SHOW, shows: [BOOKED] }),
      });
    }
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "e2e-app", status: "PENDING" }) });
  });

  const card = page.locator("[data-afa-browse-event]", { has: page.locator("h3", { hasText: JAIPUR_EVENT_TITLE }) });
  const apply = card.locator('[data-afa-apply="apply"]');
  await openArtistEventsAllCities(page, apply);
  await apply.click();

  const step = card.locator("[data-afa-overlap-step]");
  await expect(step).toBeVisible();
  await expect(step).toContainText("You already have a show at this time");
  await expect(step.locator("[data-afa-overlap-booked]")).toContainText("E2E Booked Show");
  await expect(step.locator("[data-afa-overlap-booked]")).toContainText("6:00 pm");
  await expect(step.locator("[data-afa-overlap-booked]")).toContainText("8:00 pm");
  // Evening order: the booked show starts first, so you leave it and arrive at the new one.
  await expect(step.locator("label").nth(0)).toContainText("I leave E2E Booked Show at");
  await expect(step.locator("label").nth(1)).toContainText(`I arrive at ${JAIPUR_EVENT_TITLE} at`);
  await expect(step).toContainText("30 minutes to travel");
  await expect(step.locator("[data-afa-overlap-ask-note]")).toHaveText("We ask the organiser of E2E Booked Show. No answer in 24 hours means no.");
  await expect(step).not.toContainText(/first show/i);

  await hideFloatingOverlays(page);
  await expectIsolatedShot(step, `artist-overlap-step-${isMobile ? 390 : 1440}.png`, { animations: "disabled" });

  // Leaving after the earlier show ends: refused in the form, nothing sent.
  await step.locator("[data-afa-overlap-leave]").fill("20:30");
  await step.locator("[data-afa-overlap-arrive]").fill("20:45");
  await step.locator("[data-afa-overlap-send]").click();
  await expect(step.locator("[data-afa-overlap-error]")).toHaveText("The time you leave must be during E2E Booked Show.");
  // Arriving before leaving.
  await step.locator("[data-afa-overlap-leave]").fill("19:50");
  await step.locator("[data-afa-overlap-arrive]").fill("19:30");
  await step.locator("[data-afa-overlap-send]").click();
  await expect(step.locator("[data-afa-overlap-error]")).toHaveText("You can't arrive before you leave.");
  expect(posts.length, "no request for times that don't fit").toBe(1);

  await step.locator("[data-afa-overlap-leave]").fill("19:45");
  await step.locator("[data-afa-overlap-arrive]").fill("20:15");
  await step.locator("[data-afa-overlap-send]").click();
  await expect(step).toBeHidden();
  expect(posts.length).toBe(2);
  expect(posts[1].overlapTimes).toEqual({ [BOOKED.performanceId]: { leave: "19:45", arrive: "20:15" } });
});
