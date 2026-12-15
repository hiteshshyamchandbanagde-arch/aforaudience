import type { Client } from "pg";
import type { Page } from "@playwright/test";
import { test, expect, AFTER_WRITE, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { connectQaDb } from "./helpers/qa-db";
import { HRITHIK_ARTIST_ID } from "./helpers/upcoming-fixtures";
import { useRuleViewport } from "./helpers/viewports";

/**
 * GEN-2612-002 (13 Dec) - "My Journey" guided chapters P1a, at 390 and 1440.
 *
 * As Hrithik (artist): with the admin switch PlatformSettings
 * .journeyChaptersEnabled ON, write 2 chapters in the editor, tick the
 * agreement and publish; the public profile shows "My Journey" with the
 * chapter titles, the text and the reading time. Switch OFF: the editor is
 * back to the single Journey box and the public chapter view is gone.
 *
 * Shared state (T6): the switch is global and both projects run this spec,
 * so each run holds a transaction-scoped advisory lock on its own QA
 * connection for the whole test - the 390 and 1440 runs take turns. Before
 * the test it saves the switch and Hrithik's journey columns; `finally`
 * writes both back (the switch is OFF on QA until chat turns it on).
 *
 * The public profile is cached for 30 s (artists/[id]/page.tsx
 * `revalidate = 30`), so public checks reload until the page changes.
 */

test.use({ storageState: authFile("hrithik") });

const PUBLIC_CACHE = { timeout: 75_000 };
const LOCK_KEY = "e2e-journey-chapters";
const words = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag}${i}`).join(" ");
const ROOTS = words(60, "roots");
const SPARK = words(60, "spark");

type Saved = {
  enabled: boolean;
  artist: Record<string, unknown>;
};

const JOURNEY_COLS = ["journey", "journeyChapters", "journeyLanguage", "journeyVisibility", "journeyPublishedAt", "journeyUpdatedAt", "journeyTermsVersion"] as const;

async function setSwitch(db: Client, on: boolean) {
  await db.query(`UPDATE "PlatformSettings" SET "journeyChaptersEnabled" = $1 WHERE id = 'singleton'`, [on]);
}

/** Reloads Hrithik's public profile until the chapter view is (or is not) there. */
async function expectPublicJourney(page: Page, shown: boolean) {
  await expect
    .poll(
      async () => {
        await page.goto(`/artists/${HRITHIK_ARTIST_ID}/`);
        return page.locator("[data-afa-journey-public]").count();
      },
      { message: `My Journey ${shown ? "shown" : "gone"} on the public profile`, ...PUBLIC_CACHE }
    )
    .toBe(shown ? 1 : 0);
}

test("[GEN-2612-002] My Journey: switch ON, write 2 chapters, publish, see them on the public profile; switch OFF, old view", async ({ page, isMobile }) => {
  test.setTimeout(300_000);
  await useRuleViewport(page, isMobile);

  // Lock connection: one transaction held open for the whole test. A
  // second connection does the writes so they commit straight away.
  const lock = await connectQaDb();
  const db = await connectQaDb();
  let saved: Saved | null = null;
  try {
    await lock.query("BEGIN");
    await lock.query("SELECT pg_advisory_xact_lock(hashtext($1))", [LOCK_KEY]);

    const s = await db.query(`SELECT "journeyChaptersEnabled" AS enabled FROM "PlatformSettings" WHERE id = 'singleton'`);
    const a = await db.query(`SELECT ${JOURNEY_COLS.map((c) => `"${c}"`).join(", ")} FROM "Artist" WHERE id = $1`, [HRITHIK_ARTIST_ID]);
    expect(a.rowCount, "Hrithik's Artist row exists").toBe(1);
    saved = { enabled: s.rows[0].enabled === true, artist: a.rows[0] };

    // Start clean: no chapters, no old Journey text, never published.
    await db.query(
      `UPDATE "Artist" SET "journey" = NULL, "journeyChapters" = NULL, "journeyLanguage" = NULL, "journeyVisibility" = 'PUBLIC',
         "journeyPublishedAt" = NULL, "journeyUpdatedAt" = NULL, "journeyTermsVersion" = NULL WHERE id = $1`,
      [HRITHIK_ARTIST_ID]
    );
    await setSwitch(db, true);

    await test.step("Editor (ON): 7 chapter cards; write Roots + The spark; publish", async () => {
      await gotoDashboard(page, "/dashboard/artist/edit/");
      const editor = page.locator("[data-afa-journey-editor]");
      await expect(editor).toBeVisible();
      await expect(editor.locator("[data-afa-journey-chapter]")).toHaveCount(7);
      const publish = editor.locator("[data-afa-journey-publish]");
      await expect(publish).toBeDisabled();

      const roots = editor.locator('[data-afa-journey-chapter="roots"]');
      await roots.locator("textarea").fill(ROOTS);
      await expect(roots.locator("[data-afa-journey-count]")).toHaveText("60 / 800 words"); // BUG-2612-016: counter copy now ends in "words"
      const spark = editor.locator('[data-afa-journey-chapter="spark"]');
      await spark.locator("textarea").fill(SPARK);

      // Publishable now, but the agreement is still required.
      await expect(publish).toBeDisabled();
      await editor.locator("[data-afa-journey-agree]").check();
      await expect(publish).toBeEnabled();

      const patched = page.waitForResponse((r) => r.url().includes("/api/artists/me") && r.request().method() === "PATCH", AFTER_WRITE);
      await publish.click();
      const res = await patched;
      expect(res.status(), "publish PATCH").toBe(200);
      const body = await res.json();
      expect(body.journeyPublishedAt, "journeyPublishedAt set").toBeTruthy();
      expect(body.journeyTermsVersion).toBe("2026-12-13-display-v1");
      await expect(page.locator('[data-afa-toast="success"]')).toBeVisible(AFTER_WRITE);
      await expect(editor.locator("[data-afa-journey-status]")).toHaveText("Published");
    });

    await test.step("Public profile (ON): My Journey with both chapters and the reading time", async () => {
      await expectPublicJourney(page, true);
      const section = page.locator("[data-afa-journey-public]");
      await expect(section.locator("h3")).toHaveText("My Journey");
      await expect(section.locator("[data-afa-journey-public-chapter]")).toHaveCount(2);
      await expect(section.locator('[data-afa-journey-public-chapter="roots"] h4')).toHaveText("Roots");
      await expect(section.locator('[data-afa-journey-public-chapter="spark"] h4')).toHaveText("The spark");
      await expect(section.locator('[data-afa-journey-public-chapter="roots"] p')).toHaveText(ROOTS);
      // 120 words at 200 wpm -> rounded up to 1 minute.
      await expect(section.locator("[data-afa-journey-reading-time]")).toHaveText("1 min read");
      await expect(page.locator("h3", { hasText: /^Journey$/ })).toHaveCount(0);
    });

    await test.step("Switch OFF: public chapter view gone, editor back to the single Journey box", async () => {
      await setSwitch(db, false);
      await expectPublicJourney(page, false);
      await gotoDashboard(page, "/dashboard/artist/edit/");
      await expect(page.locator("[data-afa-journey-editor]")).toHaveCount(0);
      await expect(page.locator("[data-afa-save-profile]")).toBeVisible();
      // While OFF the API refuses journey fields.
      const refused = await page.request.patch("/api/artists/me", { data: { journeyChapters: { roots: "x" } } });
      expect(refused.status()).toBe(400);
      expect((await refused.json()).error).toBe("JOURNEY_DISABLED");
    });
  } finally {
    if (saved) {
      const cols = JOURNEY_COLS.map((c, i) => `"${c}" = $${i + 2}`).join(", ");
      const values = JOURNEY_COLS.map((c) => (c === "journeyChapters" && saved!.artist[c] != null ? JSON.stringify(saved!.artist[c]) : saved!.artist[c]));
      await db.query(`UPDATE "Artist" SET ${cols} WHERE id = $1`, [HRITHIK_ARTIST_ID, ...values]);
      await setSwitch(db, saved.enabled);
    }
    await lock.query("COMMIT").catch(() => {});
    await db.end();
    await lock.end();
  }
});
