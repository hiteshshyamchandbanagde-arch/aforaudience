import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * BUG-2612-017 rule 3 (Hitesh, 15 Dec 2026) - the organiser's per-event
 * switch "Artists can't be a +1 (audience only)". Off by default; when on,
 * nobody with an Artist profile can be a +1 for that event.
 *
 * 1. Omkar (organiser) creates a draft with "Require a +1" = 2: the switch
 *    only appears once the number is above 0; turned on, it persists; on the
 *    edit page it is checked, turning it off and on again persists too.
 * 2. Hrithik (artist, NOT on this lineup) opens an audience-only show: one
 *    quiet line for the whole lineup, no "I'll be there" button; a direct
 *    POST is refused with 409 and creates no booking and no PlusOne.
 *    Atul (audience) on the same show sees no line and can still confirm.
 *
 * Regression shape: on origin/qa there is no switch on the forms and no
 * column in the payload, Hrithik sees the button and the POST returns 200.
 *
 * Writes data: one draft event (by title) and one fixture event with its
 * performance, bookings and +1s - all deleted in finally (T6). Persona state
 * is never touched.
 */

const ARTIST_B = "qa-demo-artist-partial-role"; // Shahrukh on the lineup

function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function cleanupEvent(eventId: string) {
  await withQaDb(async (db) => {
    await db.query(`DELETE FROM "PlusOne" WHERE "bookingId" IN (SELECT id FROM "Booking" WHERE "eventId" = $1) OR "performanceId" IN (SELECT id FROM "Performance" WHERE "eventId" = $1)`, [eventId]);
    await db.query(`DELETE FROM "Performance" WHERE "eventId" = $1`, [eventId]);
    await db.query(`DELETE FROM "Booking" WHERE "eventId" = $1`, [eventId]);
    await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
  });
}

async function audienceOnlyInDb(eventId: string): Promise<boolean> {
  return withQaDb(async (db) => {
    const { rows } = await db.query<{ v: boolean }>(`SELECT "plusOneAudienceOnly" AS v FROM "Event" WHERE id = $1`, [eventId]);
    return rows[0].v;
  });
}

// B6 item 1 (src/lib/edit-save-publish.ts): on a DRAFT the primary
// [data-afa-save-event] button is "Save & Publish" and publishes, which a
// draft with no venue cannot pass, so it stays on the edit page. This draft
// is saved as a draft, as an organiser would keep it.
const saveDraft = (page: Page) => page.getByRole("button", { name: "Save as Draft", exact: true }).click();

const toggle = (page: Page) => page.locator('input[type="checkbox"][data-afa-plus-one-audience-only]');

test.describe("organiser switch", () => {
  test.use({ storageState: authFile("omkar") });

  test("[BUG-2612-017] audience-only switch: shown only when +1s are required, persists on create and edit @needs-db", async ({ page, isMobile }) => {
    test.setTimeout(150_000);
    const vp = isMobile ? 390 : 1440;
    const title = `E2E plus-one audience-only ${vp} ${Date.now()}`;
    let eventId: string | null = null;
    try {
      await useRuleViewport(page, isMobile);
      await gotoDashboard(page, "/dashboard/organiser/events/create");
      const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      await page.locator('input[name="title"]').fill(title);
      await page.locator('textarea[name="description"]').fill("BUG-2612-017 e2e - audience-only +1 switch.");
      await page.locator('input[name="date"]').fill(ymd(future));
      await page.locator('input[name="startTime"]').fill("19:00");
      await page.locator('input[name="endTime"]').fill("21:00");
      await page.locator('input[name="totalSeats"]').fill("20");

      // Hidden while no +1 is required (default 0).
      await expect(toggle(page)).toHaveCount(0);
      await page.locator("input[data-afa-plus-ones-required]").fill("2");
      await expect(toggle(page)).toBeVisible();
      await expect(toggle(page)).not.toBeChecked(); // off by default
      await expect(page.getByText("Artists can still buy tickets.", { exact: true })).toBeVisible();
      await toggle(page).check();
      await toggle(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/plus-one-audience-only-create-${vp}.png`, fullPage: false });

      await page.getByRole("button", { name: "Save as Draft" }).click();
      await page.waitForURL(/\/dashboard\/organiser\/events\/(?!create)[^/]+\/?$/, { timeout: 30_000 });
      eventId = new URL(page.url()).pathname.split("/").filter(Boolean).pop() ?? null;
      expect(eventId).toBeTruthy();
      expect(await audienceOnlyInDb(eventId!)).toBe(true);

      // Edit: checked, with the "applies to new +1s only" hint.
      const editUrl = `/dashboard/organiser/events/${eventId}/edit`;
      await gotoDashboard(page, editUrl);
      await expect(toggle(page)).toBeChecked({ timeout: 20_000 });
      await expect(page.getByText(/Turning this on later keeps existing \+1s/)).toBeVisible();
      await toggle(page).uncheck();
      await saveDraft(page);
      await expect(page).toHaveURL(new RegExp(`/dashboard/organiser/events/${eventId}/?$`), { timeout: 20_000 });
      expect(await audienceOnlyInDb(eventId!)).toBe(false);

      await gotoDashboard(page, editUrl);
      await expect(toggle(page)).not.toBeChecked({ timeout: 20_000 });
      await toggle(page).check();
      await toggle(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/plus-one-audience-only-edit-${vp}.png`, fullPage: false });
      await saveDraft(page);
      await expect(page).toHaveURL(new RegExp(`/dashboard/organiser/events/${eventId}/?$`), { timeout: 20_000 });
      expect(await audienceOnlyInDb(eventId!)).toBe(true);

      // Number back to 0 hides the switch.
      await gotoDashboard(page, editUrl);
      await expect(toggle(page)).toBeChecked({ timeout: 20_000 });
      await page.locator("input[data-afa-plus-ones-required]").fill("0");
      await expect(toggle(page)).toHaveCount(0);
    } finally {
      await withQaDb(async (db) => {
        const ids = eventId ? [eventId] : [];
        const { rows } = await db.query<{ id: string }>(`SELECT id FROM "Event" WHERE title = $1`, [title]);
        for (const r of rows) if (!ids.includes(r.id)) ids.push(r.id);
        for (const id of ids) {
          await db.query(`DELETE FROM "Booking" WHERE "eventId" = $1`, [id]);
          await db.query(`DELETE FROM "TicketTier" WHERE "eventId" = $1`, [id]);
          await db.query(`DELETE FROM "Event" WHERE id = $1`, [id]);
        }
      });
    }
  });
});

test.describe("event page", () => {
  test.use({ storageState: authFile("hrithik") });

  test("[BUG-2612-017] audience-only show: an artist sees one line and no button, a direct POST is refused; audience can confirm @needs-db", async ({ page, browser, isMobile }) => {
    test.setTimeout(120_000);
    const vp = isMobile ? 390 : 1440;
    const eventId = `e2e-plus-one-audience-only-${vp}`;
    const perfB = `${eventId}-perf-b`;

    await cleanupEvent(eventId);
    try {
      await withQaDb(async (db) => {
        await db.query(
          `INSERT INTO "Event" (id, "organiserId", "venueId", title, description, type, status, date, "startTime", "endTime", "isFree", "totalSeats", "availableSeats", "maxSeatsPerBooking", "plusOnesRequired", "plusOneAudienceOnly", "updatedAt")
           VALUES ($1, 'e2efixtureorg0001org', 'qa-venue-08', 'E2E Fixture: Audience-only +1', 'A free show the plus-one-audience-only spec creates and deletes.', 'OPEN_MIC', 'APPROVED',
                   date_trunc('day', now()) + interval '60 days', '19:00', '21:00', true, 50, 50, 4, 3, true, now())`,
          [eventId]
        );
        await db.query(`INSERT INTO "Performance" (id, "eventId", "artistId", slot, duration) VALUES ($1, $2, $3, 1, 10)`, [perfB, eventId, ARTIST_B]);
      });

      await useRuleViewport(page, isMobile);
      await page.goto(`/events/${eventId}/`);
      await expect(page.getByTestId("plus-one-audience-only-line")).toHaveText(
        "The organiser wants audience members as +1s for this show, so artists can't be one.",
        { timeout: 20_000 }
      );
      await expect(page.getByTestId("plus-one-audience-only-line")).toHaveCount(1);
      await expect(page.getByRole("button", { name: /I.ll be there for/ })).toHaveCount(0);
      await page.screenshot({ path: `test-results/plus-one-audience-only-artist-${vp}.png`, fullPage: false });

      const res = await page.request.post(`/api/performances/${perfB}/plus-ones`);
      expect(res.status()).toBe(409);
      expect((await res.json()).error).toBe("The organiser wants audience members as +1s for this show, so artists can't be one.");
      const after = await withQaDb(async (db) => {
        const b = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM "Booking" WHERE "eventId" = $1`, [eventId]);
        const p = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM "PlusOne" WHERE "performanceId" = $1`, [perfB]);
        return { bookings: Number(b.rows[0].n), plusOnes: Number(p.rows[0].n) };
      });
      expect(after).toEqual({ bookings: 0, plusOnes: 0 });

      // Audience: no change - no line, button, can confirm.
      const atulCtx = await browser.newContext({ storageState: authFile("atul") });
      const atul = await atulCtx.newPage();
      try {
        await useRuleViewport(atul, isMobile);
        await atul.goto(`/events/${eventId}/`);
        const button = atul.getByRole("button", { name: /I.ll be there for/ }).filter({ visible: true }).first();
        await expect(button).toBeVisible({ timeout: 20_000 });
        await expect(atul.getByTestId("plus-one-audience-only-line")).toHaveCount(0);
        await button.click();
        await expect(atul.getByText(/You're confirmed as .*'s \+1/).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
      } finally {
        await atulCtx.close();
      }
    } finally {
      await cleanupEvent(eventId);
    }
  });
});
