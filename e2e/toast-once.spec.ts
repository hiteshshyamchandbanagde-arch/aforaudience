import { test, expect, gotoDashboard, AFTER_WRITE } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { FIXTURE_EVENT_ID } from "./helpers/roles";
import { useRuleViewport } from "./helpers/viewports";
import en from "../src/lib/i18n/dictionaries/en";

/**
 * BUG-2612-032 - saving an event showed "Event saved." twice. Saves the
 * fixture event from its edit page at 390 and 1440 and counts the toasts:
 * exactly one carries that text, and it is still one a moment later.
 *
 * Owns its data (T8): the save request (PATCH /api/events/<id>) and any
 * venue-booking POST are answered by page.route, so nothing is written to
 * the QA fixture. The edit page only reads it.
 */

const EDIT_URL = `/dashboard/organiser/events/${FIXTURE_EVENT_ID}/edit/`;
const SAVED = en.organiserDashboard.editEvent.eventSaved;

test.use({ storageState: authFile("fixtureOrganiser") });

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test("[BUG-2612-032] saving an event shows exactly one 'Event saved.' toast", async ({ page }) => {
  await page.route(new RegExp(`/api/events/${FIXTURE_EVENT_ID}/?(\\?.*)?$`), async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: FIXTURE_EVENT_ID }) });
  });
  await page.route(/\/api\/venue-bookings\/?$/, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await gotoDashboard(page, EDIT_URL);
  // The fixture is APPROVED, so this is "Save Changes"; on a DRAFT the same
  // button is "Save & Publish" and publishes (B6 item 1).
  await expect(page.locator("[data-afa-save-event]")).toHaveText(en.organiserDashboard.editEvent.saveChanges);
  await page.locator("[data-afa-save-event]").click();

  const toasts = page.locator("[data-afa-toast]").filter({ hasText: SAVED });
  await expect(toasts.first()).toBeVisible(AFTER_WRITE);
  await expect(toasts).toHaveCount(1);
  // A second copy arriving late (after the navigation to the event page) counts too.
  await page.waitForTimeout(1500);
  await expect(toasts).toHaveCount(1);
});
