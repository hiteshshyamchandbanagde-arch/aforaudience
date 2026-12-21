import { test, expect, gotoDashboard } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";
import { authFile } from "./helpers/personas";

/**
 * GEN-2612-015 - when admin approves an event's special note, the
 * organiser gets a "Note approved" push (self-tested in
 * scripts/event-note-review.test.ts) and the organiser's event page shows
 * the approved status, the counterpart of BUG-2612-023's reject banner.
 * At 390 and 1440.
 *
 * Owns its data (T8): Omkar's seeded event is served through page.route
 * with the note marked APPROVED / PENDING; nothing in QA is written.
 */

// Omkar's seeded "full" organiser event (scripts/qa-seed.ts).
const EVENT_ID = "qa-demo-event-full-9";

test.use({ storageState: authFile("omkar") });

async function serveNote(page: import("@playwright/test").Page, status: string) {
  await page.route(`**/api/events/${EVENT_ID}/owner**`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({
      response: res,
      json: { ...body, specialNotes: "Doors open 30 minutes early", specialNotesStatus: status, specialNotesRejectionReason: null },
    });
  });
}

test("[GEN-2612-015] an approved special note shows the approved status on the event page", async ({ page, isMobile }, testInfo) => {
  await useRuleViewport(page, isMobile);
  await serveNote(page, "APPROVED");
  await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}/`);

  const banner = page.locator("[data-afa-note-approved-banner]");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Approved — visible on your event page");
  await expect(page.locator("[data-afa-note-rejected-banner]")).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await testInfo.attach(`note-approved-banner-${isMobile ? 390 : 1440}`, {
    body: await banner.screenshot(),
    contentType: "image/png",
  });
});

test("[GEN-2612-015] no approved status while the note is pending", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await serveNote(page, "PENDING");
  await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}/`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("[data-afa-note-approved-banner]")).toHaveCount(0);
});
