import { PNG } from "pngjs";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";

/**
 * Logo intro polish (GEN-2612-003, Hitesh 15 Dec 2026), at 390
 * (mobile-chrome) and 1440 (chromium-desktop). Unit side:
 * scripts/logo-intro-polish.test.ts. Read-only.
 *
 * 1. Inner feet: in the settled intro (every animation at its end, timers
 *    frozen, i.e. just before the fade) the gold layer is drawn in full:
 *    its lower band, where both inner feet are, renders the same as the
 *    unmasked gold artwork. On 969a51d an 84deg wedge at the bottom stayed
 *    masked (draw ended at 262deg), so this failed there.
 * 2. Stage fades in from black: before play the stage is plain
 *    --afa-surface-inverse (same as #afa-logo-cover), the lit theatre is
 *    ~0 at the start of play and ~1 by 350 ms, lights down at 600 ms.
 * 3. Status bar: the effective theme colour (the first theme-color meta)
 *    is the cover's --afa-surface-inverse while the intro shows and back
 *    to its value from before after a natural close, Skip, and when no
 *    intro plays. No hydration warning.
 *
 * Playwright sets navigator.webdriver, so the intro only plays here
 * because the URL carries intro=force.
 */

const INTRO = '[data-testid="logo-intro"]';

/** The theme colour the browser uses: the first theme-color meta in the document. */
const effectiveTheme = (page: Page) =>
  page.evaluate(
    () =>
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content") ?? null,
  );

/** --afa-surface-inverse as the browser computes it (rgb()). */
const inverseColour = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("i");
    probe.style.color = "var(--afa-surface-inverse)";
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });

/** The resting theme colour: a page load without the intro (automation, no intro=force). */
async function restingTheme(page: Page) {
  await page.goto("/events");
  await expect(page.locator(INTRO)).toHaveCount(0);
  const theme = await effectiveTheme(page);
  expect(theme, "a theme-color meta on the resting page").toBeTruthy();
  expect(
    await page.locator("meta[data-afa-intro-theme]").count(),
    "no intro meta without the intro",
  ).toBe(0);
  return theme;
}

/** Hydration warnings about the theme-color meta (local `next dev` also
 * reports the cover div's style, set by its own script since before this
 * change; that one is not about the status bar). */
function watchHydration(page: Page) {
  const warnings: string[] = [];
  page.on("console", (m) => {
    const t = m.text();
    if (
      /hydrat|did not match|didn't match/i.test(t) &&
      /theme-color|<meta|afa-intro-theme/i.test(t)
    )
      warnings.push(t);
  });
  return warnings;
}

test.describe("logo intro polish (GEN-2612-003)", () => {
  test("settled intro: the gold arch is drawn in full, inner feet included", async ({
    page,
  }) => {
    // Freeze the page's timers so the intro stays up (the settled frame just before the fade).
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1_000));
    await page.goto("/events?intro=force");
    const intro = page.locator(INTRO);
    await expect(intro.locator("[data-logo-version]")).toHaveClass(/play/);
    const gold = intro.locator('img[src="/brand/v2/gold.webp"]');
    await expect
      .poll(() =>
        gold.evaluate(
          (img) =>
            (img as HTMLImageElement).complete &&
            (img as HTMLImageElement).naturalWidth > 0,
        ),
      )
      .toBe(true);
    // Jump every finite animation to its end, then show the gold layer alone.
    await page.evaluate(() =>
      document.getAnimations().forEach((a) => {
        if (Number.isFinite(a.effect?.getComputedTiming().endTime as number))
          a.finish();
      }),
    );
    await gold.evaluate((img) => {
      for (const sib of Array.from(img.parentElement!.children))
        if (sib !== img) (sib as HTMLElement).style.visibility = "hidden";
      for (const el of Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-testid="logo-intro"] canvas, [data-testid="logo-intro"] [class*="glow"]',
        ),
      ))
        el.style.visibility = "hidden";
      document
        .querySelectorAll("nextjs-portal")
        .forEach((el) => ((el as HTMLElement).style.display = "none"));
    });
    const box = await gold.boundingBox();
    expect(box, "gold layer box").toBeTruthy();
    // The lower band (bottom 40 %): both inner feet and the arch's base.
    const clip = {
      x: box!.x,
      y: box!.y + box!.height * 0.6,
      width: box!.width,
      height: box!.height * 0.4,
    };
    const drawn = PNG.sync.read(
      await page.screenshot({ clip, animations: "disabled" }),
    );
    await gold.evaluate((img) => {
      (img as HTMLElement).style.setProperty("mask", "none");
      (img as HTMLElement).style.setProperty("-webkit-mask", "none");
    });
    const full = PNG.sync.read(
      await page.screenshot({ clip, animations: "disabled" }),
    );
    expect(drawn.width).toBe(full.width);
    let differ = 0;
    let gilded = 0;
    for (let i = 0; i < full.data.length; i += 4) {
      const d = Math.max(
        ...[0, 1, 2].map((k) => Math.abs(full.data[i + k] - drawn.data[i + k])),
      );
      if (d > 24) differ++;
      if (full.data[i] > 80) gilded++;
    }
    const px = full.width * full.height;
    console.log(`gold lower band: ${differ} of ${gilded} gold pixels differ from the full artwork (${((differ / gilded) * 100).toFixed(2)} %)`);
    expect(
      gilded / px,
      "the unmasked gold shows in the lower band (sanity)",
    ).toBeGreaterThan(0.02);
    // 969a51d: a large share of the gold in this band (the inner feet) stayed masked.
    expect(
      differ / gilded,
      `pixels differing from the full gold artwork: ${differ} of ${gilded} gold`,
    ).toBeLessThan(0.01);
  });

  test.describe("stage", () => {
    // The service worker would fetch the artwork past page.route: blocked here.
    test.use({ serviceWorkers: "block" });
    test("stage fades in from black: plain --afa-surface-inverse before play, lit theatre 0 -> 1 by 350 ms", async ({
      page,
    }) => {
      // Hold the artwork and the timers (paused at once, so the 600 ms
      // preload timer cannot fire) so the stage waits before play.
      const t0 = Date.now();
      await page.clock.install({ time: t0 });
      await page.clock.pauseAt(new Date(t0 + 1));
      await page.route("**/brand/v2/*.webp", () => {
        /* never answered: preload keeps waiting */
      });
      // The stubbed artwork never loads, so the load event never comes.
    await page.goto("/events?intro=force", { waitUntil: "domcontentloaded" });
      const intro = page.locator(INTRO);
      const stage = intro.locator("[data-logo-version]");
      await expect(stage).toBeVisible();
      await expect(stage).not.toHaveClass(/play/);
      const haze = intro.locator('[data-testid="logo-intro-haze"]');
      await expect(haze, "no lit theatre before play").toHaveCSS(
        "opacity",
        "0",
      );
      await expect(intro.locator('[data-testid="logo-intro-stage"]')).toHaveCSS(
        "opacity",
        "0",
      );
      await expect(stage, "stage = --afa-surface-inverse").toHaveCSS(
        "background-color",
        await inverseColour(page),
      );
      expect(
        await page
          .locator("#afa-logo-cover")
          .evaluate((c) => getComputedStyle(c).backgroundColor),
        "cover = stage colour, no jump",
      ).toBe(await inverseColour(page));

      // Play (the preload wait ends): read the lit theatre at fixed animation times.
      await page.clock.runFor(700);
      await expect(stage).toHaveClass(/play/);
      const at = (ms: number) =>
        haze.evaluate((el, t) => {
          const anims = el.getAnimations();
          anims.forEach((a) => {
            a.pause();
            a.currentTime = t;
          });
          return Number(getComputedStyle(el).opacity);
        }, ms);
      expect(await at(0), "haze at 0 ms").toBeLessThan(0.05);
      expect(await at(150), "haze at 150 ms (fading in)").toBeGreaterThan(0.3);
      expect(await at(350), "haze at 350 ms").toBeGreaterThan(0.95);
      expect(
        await at(590),
        "still lit just before the house lights go down",
      ).toBeGreaterThan(0.95);
      expect(
        await at(1100),
        "house lights down by 1.0 s, as before",
      ).toBeLessThan(0.05);
    });
  });

  test("sound replay: the new stage starts from black too", async ({ page }) => {
    // play() is stubbed to start at once (no real audio needed): the replay starts on "playing".
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = function () {
        setTimeout(() => this.dispatchEvent(new Event("playing")), 0);
        return Promise.resolve();
      };
      HTMLMediaElement.prototype.pause = function () {};
    });
    await page.goto("/events?intro=force");
    const intro = page.locator(INTRO);
    const haze = intro.locator('[data-testid="logo-intro-haze"]');
    await expect(intro.locator("[data-logo-version]")).toHaveClass(/play/);
    const first = await haze.elementHandle();
    await page.locator('[data-testid="logo-intro-sound"]').click();
    // The stage remounts: a new haze element whose fade-in starts at 0.
    await expect.poll(async () => (await haze.elementHandle())?.evaluate((el, old) => el !== old, first)).toBe(true);
    await expect(intro.locator("[data-logo-version]")).toHaveClass(/play/);
    const at = (ms: number) =>
      haze.evaluate((el, t) => {
        el.getAnimations().forEach((a) => {
          a.pause();
          a.currentTime = t;
        });
        return Number(getComputedStyle(el).opacity);
      }, ms);
    expect(await at(0), "replay haze at 0 ms").toBeLessThan(0.05);
    expect(await at(350), "replay haze at 350 ms").toBeGreaterThan(0.95);
  });

  test("status bar: dark while the intro shows, back to its value after the natural close", async ({
    page,
  }) => {
    const warnings = watchHydration(page);
    const resting = await restingTheme(page);
    await page.goto("/events?intro=force");
    await expect(page.locator(INTRO)).toBeVisible();
    expect(
      await effectiveTheme(page),
      "intro: theme colour = --afa-surface-inverse",
    ).toBe(await inverseColour(page));
    expect(
      await page.locator("meta[data-afa-intro-theme]").count(),
      "one intro meta",
    ).toBe(1);
    // Natural close (by ~3 s): the colour returns as the fade starts.
    await expect(page.locator(INTRO)).toHaveCount(0, { timeout: 6_000 });
    expect(await effectiveTheme(page), "after the natural close").toBe(resting);
    expect(await page.locator("meta[data-afa-intro-theme]").count()).toBe(0);
    // Client-side navigation afterwards (Next may re-render its meta): still the resting colour.
    await page.goto("/venues");
    expect(await effectiveTheme(page)).toBe(resting);
    expect(warnings, "no hydration warning").toEqual([]);
  });

  test("status bar: Skip and Esc put it back as the fade starts", async ({
    page,
  }) => {
    const resting = await restingTheme(page);
    for (const how of ["skip", "esc"] as const) {
      await page.goto("/events?intro=force");
      const intro = page.locator(INTRO);
      await expect(intro).toBeVisible();
      await expect
        .poll(() => effectiveTheme(page), {
          message: `${how}: dark while it shows`,
        })
        .toBe(await inverseColour(page));
      if (how === "skip")
        await page.locator('[data-testid="logo-intro-skip"]').click();
      else await page.keyboard.press("Escape");
      // Right away, while the overlay is still fading.
      expect(
        await effectiveTheme(page),
        `${how}: resting colour as the fade starts`,
      ).toBe(resting);
      await expect(intro).toHaveCount(0);
      expect(await effectiveTheme(page), `${how}: resting colour after`).toBe(
        resting,
      );
    }
  });

  test("status bar: no intro (seen this session) leaves the resting colour and no intro meta", async ({
    page,
  }) => {
    const resting = await restingTheme(page);
    // Not under automation the cover script runs; with the session flag set it does nothing.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
      sessionStorage.setItem("afa_logo_intro_seen", "1");
    });
    await page.goto("/events");
    await expect(page.locator(INTRO)).toHaveCount(0);
    expect(await effectiveTheme(page)).toBe(resting);
    expect(await page.locator("meta[data-afa-intro-theme]").count()).toBe(0);
  });
});
