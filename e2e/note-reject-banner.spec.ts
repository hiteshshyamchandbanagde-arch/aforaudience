import { test, expect, gotoDashboard } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";
import { authFile } from "./helpers/personas";

/**
 * BUG-2612-023 - when admin rejects an event's special note, the
 * organiser's event page says so ("Special note rejected · Reason: ...")
 * with an Edit note link to the note field. Before, the reason showed only
 * inside Edit Event. At 390 and 1440.
 *
 * Owns its data (docs/testing-rules.md T8): Omkar's seeded event is
 * served through page.route with the note marked REJECTED; nothing in QA
 * is written. A second test checks the banner is absent when the note is
 * not rejected.
 */

// Omkar's seeded "full" organiser event (scripts/qa-seed.ts).
const EVENT_ID = "qa-demo-event-full-9";
const REASON = "Please remove the phone number from the note";

test.use({ storageState: authFile("omkar") });

async function serveNote(page: import("@playwright/test").Page, status: string, reason: string | null) {
  await page.route(`**/api/events/${EVENT_ID}/owner**`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({
      response: res,
      json: { ...body, specialNotes: "Call 98xxxxxx for entry", specialNotesStatus: status, specialNotesRejectionReason: reason },
    });
  });
}

test("[BUG-2612-023] a rejected special note shows a banner with the reason and an Edit note link", async ({ page, isMobile }, testInfo) => {
  await useRuleViewport(page, isMobile);
  await serveNote(page, "REJECTED", REASON);
  await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}/`);

  const banner = page.locator("[data-afa-note-rejected-banner]");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(`Special note rejected · Reason: ${REASON}`);

  const edit = banner.locator("[data-afa-edit-note-link]");
  await expect(edit).toHaveText("Edit note");
  await expect(edit).toHaveAttribute("href", new RegExp(`/dashboard/organiser/events/${EVENT_ID}/edit/?#special-notes$`));

  // The banner fits the width: no sideways scroll at 390.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await testInfo.attach(`note-rejected-banner-${isMobile ? 390 : 1440}`, {
    body: await banner.screenshot(),
    contentType: "image/png",
  });

  // The link lands on the note field.
  await edit.click();
  await expect(page).toHaveURL(/#special-notes$/);
  await expect(page.locator("#special-notes")).toBeInViewport();
});

test("[BUG-2612-023] no banner when the note is approved", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await serveNote(page, "APPROVED", null);
  await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}/`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("[data-afa-note-rejected-banner]")).toHaveCount(0);
});
