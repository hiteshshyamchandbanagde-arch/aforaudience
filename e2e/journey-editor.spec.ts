import type { Client } from "pg";
import type { Page } from "@playwright/test";
import { test, expect, AFTER_WRITE, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { connectQaDb } from "./helpers/qa-db";
import { contrastOf } from "./helpers/contrast";
import { HRITHIK_ARTIST_ID } from "./helpers/upcoming-fixtures";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-013..016 (15 Dec, Hitesh's phone test as Hrithik) - artist Edit
 * Profile + My Journey, at 390 and 1440.
 *
 * 013: the Tour card was hard-coded white under light text.
 * 014: the journey "Save draft" used `outline` (near-black, for the orange
 *      fill) on a dark card.
 * 015: Save Profile dropped unsaved My Journey text and redirected.
 * 016: once published + Public (current terms) the editor says
 *      "Save changes" and hides the agreement and Publish.
 *
 * Shared state (T6): same advisory lock key as journey-chapters.spec.ts, so
 * every spec writing Hrithik's journey columns or the switch takes turns.
 * Each test saves the switch and the journey columns first and writes both
 * back in `finally` (the switch is ON on QA and stays ON).
 */

test.use({ storageState: authFile("hrithik") });

const LOCK_KEY = "e2e-journey-chapters";
const JOURNEY_COLS = ["journey", "journeyChapters", "journeyLanguage", "journeyVisibility", "journeyPublishedAt", "journeyUpdatedAt", "journeyTermsVersion"] as const;
const TERMS = "2026-12-13-display-v1";
const words = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag}${i}`).join(" ");
const isArtistPatch = (r: { url(): string; method(): string }) => r.url().includes("/api/artists/me") && r.method() === "PATCH";

type Seed = { chapters: Record<string, string> | null; publishedAt: Date | null; terms: string | null; visibility?: "PUBLIC" | "PRIVATE" };

/** Runs `body` with the switch ON and Hrithik's journey seeded; restores both. */
async function withJourney(seed: Seed, body: (db: Client) => Promise<void>) {
  const lock = await connectQaDb();
  const db = await connectQaDb();
  let saved: { enabled: boolean; artist: Record<string, unknown> } | null = null;
  try {
    await lock.query("BEGIN");
    await lock.query("SELECT pg_advisory_xact_lock(hashtext($1))", [LOCK_KEY]);
    const s = await db.query(`SELECT "journeyChaptersEnabled" AS enabled FROM "PlatformSettings" WHERE id = 'singleton'`);
    const a = await db.query(`SELECT ${JOURNEY_COLS.map((c) => `"${c}"`).join(", ")} FROM "Artist" WHERE id = $1`, [HRITHIK_ARTIST_ID]);
    expect(a.rowCount, "Hrithik's Artist row exists").toBe(1);
    saved = { enabled: s.rows[0].enabled === true, artist: a.rows[0] };

    await db.query(
      `UPDATE "Artist" SET "journey" = NULL, "journeyChapters" = $2, "journeyLanguage" = 'en', "journeyVisibility" = $3,
         "journeyPublishedAt" = $4, "journeyUpdatedAt" = NULL, "journeyTermsVersion" = $5 WHERE id = $1`,
      [HRITHIK_ARTIST_ID, seed.chapters ? JSON.stringify(seed.chapters) : null, seed.visibility ?? "PUBLIC", seed.publishedAt, seed.terms]
    );
    await db.query(`UPDATE "PlatformSettings" SET "journeyChaptersEnabled" = true WHERE id = 'singleton'`);
    await body(db);
  } finally {
    if (saved) {
      const cols = JOURNEY_COLS.map((c, i) => `"${c}" = $${i + 2}`).join(", ");
      const values = JOURNEY_COLS.map((c) => (c === "journeyChapters" && saved!.artist[c] != null ? JSON.stringify(saved!.artist[c]) : saved!.artist[c]));
      await db.query(`UPDATE "Artist" SET ${cols} WHERE id = $1`, [HRITHIK_ARTIST_ID, ...values]);
      await db.query(`UPDATE "PlatformSettings" SET "journeyChaptersEnabled" = $1 WHERE id = 'singleton'`, [saved.enabled]);
    }
    await lock.query("COMMIT").catch(() => {});
    await db.end();
    await lock.end();
  }
}

async function openEditor(page: Page) {
  await gotoDashboard(page, "/dashboard/artist/edit/");
  const editor = page.locator("[data-afa-journey-editor]");
  await expect(editor).toBeVisible();
  return editor;
}

test("[BUG-2612-013] Tour card: label, hint, inputs and Add button readable (>= 4.5:1), filled state too", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await gotoDashboard(page, "/dashboard/artist/edit/");
  const tour = page.locator("[data-afa-tour]");
  await expect(tour).toBeVisible();
  // Local rows only - nothing is saved.
  await tour.locator("[data-afa-tour-add]").click();
  const row = tour.locator("[data-afa-tour-stop]").last();
  await row.locator("[data-afa-tour-city]").fill("Berlin");
  await row.locator("[data-afa-tour-country]").fill("Germany");
  for (const [name, el] of [
    ["Tour label", tour.locator("label").first()],
    ["Tour hint", tour.locator("p").first()],
    ["Add tour stop", tour.locator("[data-afa-tour-add]")],
    ["filled city", row.locator("[data-afa-tour-city]")],
    ["filled country", row.locator("[data-afa-tour-country]")],
  ] as const) {
    expect(await contrastOf(el), `${name} contrast`).toBeGreaterThanOrEqual(4.5);
  }
});

test("[BUG-2612-014] My Journey Save draft is readable on its dark card (>= 4.5:1)", async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await useRuleViewport(page, isMobile);
  await withJourney({ chapters: null, publishedAt: null, terms: null }, async () => {
    const editor = await openEditor(page);
    const save = editor.locator("[data-afa-journey-save]");
    await expect(save).toHaveText("Save draft");
    expect(await contrastOf(save), "Save draft contrast").toBeGreaterThanOrEqual(4.5);
  });
});

test("[BUG-2612-015] Save Profile keeps My Journey text: saved when changed, kept on the page when it can't be", async ({ page, isMobile }) => {
  test.setTimeout(180_000);
  await useRuleViewport(page, isMobile);
  await withJourney({ chapters: null, publishedAt: null, terms: null }, async (db) => {
    const ROOTS = words(12, "bug015roots");

    await test.step("Unchanged journey: Save Profile sends no journey fields", async () => {
      await openEditor(page);
      const patched = page.waitForRequest((r) => isArtistPatch(r), AFTER_WRITE);
      await page.locator("[data-afa-save-profile]").click();
      const body = (await patched).postDataJSON();
      expect(body.journeyChapters, "no journeyChapters").toBeUndefined();
      expect(body.journeyVisibility, "no journeyVisibility").toBeUndefined();
      await page.waitForURL(/\/dashboard\/artist\/?$/, AFTER_WRITE);
    });

    await test.step("Type a chapter, Save Profile, reload: the text is saved (as a draft, not published)", async () => {
      const editor = await openEditor(page);
      await editor.locator('[data-afa-journey-chapter="roots"] textarea').fill(ROOTS);
      const patched = page.waitForRequest((r) => isArtistPatch(r), AFTER_WRITE);
      await page.locator("[data-afa-save-profile]").click();
      const body = (await patched).postDataJSON();
      expect(body.publish, "never publishes").toBeUndefined();
      expect(body.agreeTerms, "never agrees").toBeUndefined();
      await page.waitForURL(/\/dashboard\/artist\/?$/, AFTER_WRITE);

      const again = await openEditor(page);
      await expect(again.locator('[data-afa-journey-chapter="roots"] textarea')).toHaveValue(ROOTS);
      const row = await db.query(`SELECT "journeyChapters", "journeyPublishedAt" FROM "Artist" WHERE id = $1`, [HRITHIK_ARTIST_ID]);
      expect(row.rows[0].journeyChapters?.roots).toBe(ROOTS);
      expect(row.rows[0].journeyPublishedAt, "still unpublished").toBeNull();
    });

    await test.step("Chapter over the limit: error, nothing sent, page and text stay", async () => {
      const editor = await openEditor(page);
      const long = words(801, "x");
      await editor.locator('[data-afa-journey-chapter="spark"] textarea').fill(long);
      let sent = false;
      page.on("request", (r) => {
        if (isArtistPatch(r)) sent = true;
      });
      await page.locator("[data-afa-save-profile]").click();
      await expect(page.locator('[data-afa-toast="error"]')).toBeVisible(AFTER_WRITE);
      expect(sent, "no PATCH sent").toBe(false);
      await expect(page).toHaveURL(/\/dashboard\/artist\/edit\/?$/);
      await expect(editor.locator('[data-afa-journey-chapter="spark"] textarea')).toHaveValue(long);
    });

    await test.step("Server rejects the journey: error, page and text stay", async () => {
      const editor = await openEditor(page);
      const text = words(5, "bug015rejected");
      await editor.locator('[data-afa-journey-chapter="next"] textarea').fill(text);
      await page.route("**/api/artists/me**", (route) =>
        route.request().method() === "PATCH"
          ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "JOURNEY_INVALID", fieldErrors: { next: "TOO_LONG" } }) })
          : route.fallback()
      );
      await page.locator("[data-afa-save-profile]").click();
      await expect(page.locator('[data-afa-toast="error"]')).toBeVisible(AFTER_WRITE);
      await expect(page).toHaveURL(/\/dashboard\/artist\/edit\/?$/);
      await expect(editor.locator('[data-afa-journey-chapter="next"] textarea')).toHaveValue(text);
      await page.unroute("**/api/artists/me**");
    });
  });
});

test("[BUG-2612-016] Published + Public: 'Save changes', no agreement or Publish; older terms or never published keep them", async ({ page, isMobile }) => {
  test.setTimeout(180_000);
  await useRuleViewport(page, isMobile);
  const chapters = { roots: words(60, "roots"), spark: words(60, "spark") };
  const publishedAt = new Date("2026-12-14T10:00:00Z");

  await test.step("Published, Public, current terms", async () => {
    await withJourney({ chapters, publishedAt, terms: TERMS }, async () => {
      const editor = await openEditor(page);
      await expect(editor.locator("[data-afa-journey-save]")).toHaveText("Save changes");
      await expect(editor.locator("[data-afa-journey-agree]")).toHaveCount(0);
      await expect(editor.locator("[data-afa-journey-publish]")).toHaveCount(0);
      await expect(editor.locator('[data-afa-journey-chapter="roots"] [data-afa-journey-count]')).toHaveText("60 / 800 words");
    });
  });

  await test.step("Published with an older terms version: agreement and Publish shown", async () => {
    await withJourney({ chapters, publishedAt, terms: "2026-01-01-old" }, async () => {
      const editor = await openEditor(page);
      await expect(editor.locator("[data-afa-journey-agree]")).toBeVisible();
      await expect(editor.locator("[data-afa-journey-publish]")).toBeVisible();
    });
  });

  await test.step("Never published: Save draft, agreement and Publish shown", async () => {
    await withJourney({ chapters, publishedAt: null, terms: null }, async () => {
      const editor = await openEditor(page);
      await expect(editor.locator("[data-afa-journey-save]")).toHaveText("Save draft");
      await expect(editor.locator("[data-afa-journey-agree]")).toBeVisible();
      await expect(editor.locator("[data-afa-journey-publish]")).toBeVisible();
    });
  });
});
