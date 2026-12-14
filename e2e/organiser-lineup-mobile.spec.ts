import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
// Aliased: not a React hook, the lint rule only goes by the "use" prefix.
import { useRuleViewport as setRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-007 (Hitesh manual QA 13-14 Dec 2026) - the organiser Lineup
 * builder was unusable on a phone: each SortableRow was one non-wrapping
 * flex row, so at 390px the artist-name column shrank to 0 (name invisible),
 * the start-end time wrapped onto 4 lines and the row pushed the whole page
 * sideways (bottom tab bar cut off).
 *
 * Checks: at 390 the artist name is visible with real width, the time sits
 * on one line, the controls drop below the name, and
 * document.documentElement.scrollWidth <= window.innerWidth. At 1440 the row
 * stays one line (controls beside the name). Screenshots of the row go to
 * test-results/ for the handoff.
 *
 * Regression shape: on origin/qa the 390 name width is ~0 and the page
 * overflows horizontally, so this fails; on the branch it passes.
 *
 * Writes data: one Omkar event with one Hrithik performance, deleted in
 * finally (T6). No persona state changes.
 */
test.use({ storageState: authFile("omkar") });

function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function dropEvent(eventId: string) {
  await withQaDb(async (db) => {
    await db.query(`DELETE FROM "Performance" WHERE "eventId" = $1`, [eventId]);
    await db.query(`DELETE FROM "TicketTier" WHERE "eventId" = $1`, [eventId]);
    await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
  });
}

test("[BUG-2612-007] lineup row: artist name visible, no sideways scroll at 390, one line at 1440 @needs-db", async ({ page, isMobile }) => {
  test.setTimeout(90_000);
  const vp = isMobile ? 390 : 1440;
  const ev = await page.request.post("/api/events", {
    data: {
      title: `E2E BUG-2612-007 lineup ${vp} ${Date.now()}`,
      description: "Lineup mobile layout e2e.",
      type: "OPEN_MIC",
      date: ymd(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)),
      startTime: "19:00",
      endTime: "21:00",
      isFree: true,
      totalSeats: 20,
    },
  });
  expect(ev.status(), await ev.text()).toBeLessThan(300);
  const evBody = await ev.json();
  const eventId = (evBody.event?.id ?? evBody.id) as string;
  const perfId = `e2e-perf-lineup-${vp}-${Date.now()}`;
  try {
    await withQaDb(async (db) => {
      const a = await db.query<{ id: string }>(
        `SELECT a.id FROM "Artist" a JOIN "User" u ON u.id = a."userId" WHERE u.email = 'hrithik.artist@aforaudience.qa'`
      );
      expect(a.rows.length, "Hrithik needs an artist profile on QA").toBe(1);
      // BUY_IN shows the widest compensation badge (label + amount).
      await db.query(
        `INSERT INTO "Performance" (id, "eventId", "artistId", slot, duration, "compensationType", "buyInAmount")
         VALUES ($1, $2, $3, 1, 15, 'BUY_IN'::"CompensationType", 200)`,
        [perfId, eventId, a.rows[0].id]
      );
    });

    await setRuleViewport(page, isMobile);
    await gotoDashboard(page, `/dashboard/organiser/events/${eventId}/lineup`);
    const row = page.locator(`[data-afa-lineup-row="${perfId}"]`);
    await expect(row).toBeVisible();

    const name = row.locator("[data-afa-lineup-artist]");
    await expect(name).toBeVisible();
    await expect(name).not.toHaveText("");
    const nameBox = (await name.boundingBox())!;
    expect(nameBox.width, "artist name has real width").toBeGreaterThan(60);

    // Start-end time on one line (it wrapped to 4 lines before).
    const time = row.locator("[data-afa-lineup-time]");
    await expect(time).toBeVisible();
    const timeLines = await time.evaluate((el) => {
      const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2;
      return Math.round(el.getBoundingClientRect().height / lh);
    });
    expect(timeLines).toBe(1);

    const mainBox = (await row.locator(".afa-lineup-main").boundingBox())!;
    const controlsBox = (await row.locator(".afa-lineup-controls").boundingBox())!;
    if (isMobile) {
      expect(controlsBox.y, "controls on a second line below the name").toBeGreaterThanOrEqual(mainBox.y + mainBox.height - 1);
    } else {
      expect(Math.abs(controlsBox.y + controlsBox.height / 2 - (mainBox.y + mainBox.height / 2)), "one line on desktop").toBeLessThan(4);
    }

    const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(overflow.sw, `page scrollWidth ${overflow.sw} vs innerWidth ${overflow.iw}`).toBeLessThanOrEqual(overflow.iw);

    await row.screenshot({ path: `test-results/bug-2612-007-lineup-row-${vp}.png` });
    await page.screenshot({ path: `test-results/bug-2612-007-lineup-page-${vp}.png`, fullPage: true });
  } finally {
    await dropEvent(eventId);
  }
});
