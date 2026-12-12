import { readFileSync } from "node:fs";
import { test, expect } from "./helpers/test";

/**
 * New-logo preview switch (Hitesh, 6 Dec 2026). The v2 logo (gold arch,
 * terracotta curtains, three birds) ships behind ?newlogo=1, OFF by
 * default. Runs at 390 (mobile-chrome) and 1440 (chromium-desktop).
 * Unit side: scripts/new-logo-preview.test.ts. Read-only (the cookie is
 * per test context). Screenshot baselines only for the intro's final
 * frame (House lights down, Hitesh 12 Dec 2026), at 390 and 1440.
 *
 * Playwright sets navigator.webdriver, so the intro only plays here
 * because the URL carries intro=force.
 */

const mark = '[data-testid="new-logo-mark"]';

test.describe("new-logo preview switch", () => {
  test("with no flag nothing changes: no intro, no v2 mark, no cookie", async ({ page, context }) => {
    await page.goto("/events");
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0);
    await expect(page.locator(mark)).toHaveCount(0);
    await expect(page.locator("#afa-logo-cover")).toBeHidden();
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === "afa_newlogo")).toBeUndefined();
  });

  test("?newlogo=1&intro=force shows the intro, Skip closes it, header shows the v2 mark", async ({ page, context }) => {
    await page.goto("/events?newlogo=1&intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro).toBeVisible();
    const skip = page.locator('[data-testid="logo-intro-skip"]');
    await expect(skip).toBeVisible();
    const box = await skip.boundingBox();
    expect(box && box.height >= 44, "Skip is at least 44 px tall").toBeTruthy();
    await skip.click();
    await expect(intro).toHaveCount(0);

    // Header mark: at least one visible v2 mark (MobileTopBar at 390, SiteNav at 1440).
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    await expect(page.locator(mark).first()).toHaveAttribute("src", "/brand/v2/mark-96.png");
    await expect(page.locator(mark).first()).toHaveAttribute("alt", "");

    // Favicon swapped to the v2 file.
    await expect(page.locator('link[rel="icon"][data-afa-newlogo="1"]').first()).toHaveAttribute("href", /\/brand\/v2\/favicon-/);

    // The cookie keeps it ON for the next page, without the flag.
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "afa_newlogo")?.value).toBe("1");
    await page.goto("/events");
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    // ...but the intro does not play again (automation, no intro=force).
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0);
  });

  test("Esc also closes the intro and the page scrolls again", async ({ page }) => {
    await page.goto("/events?newlogo=1&intro=force");
    await expect(page.locator('[data-testid="logo-intro"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  });

  test("the intro closes by itself within 5 s", async ({ page }) => {
    await page.goto("/events?newlogo=1&intro=force");
    await expect(page.locator('[data-testid="logo-intro"]')).toBeVisible();
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0, { timeout: 6_000 });
  });

  // House lights down (Hitesh, 12 Dec 2026): the phone curtain intro is
  // replaced by "spotlight"; desktop "open" plays the same sequence.
  // Timing unit side: scripts/new-logo-preview.test.ts.
  test("intro is House lights down: right version, no curtain panels, real logo layers + wordmark + tagline", async ({ page }) => {
    await page.goto("/events?newlogo=1&intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro).toBeVisible();
    const phone = (page.viewportSize()?.width ?? 1440) < 760;
    const stage = intro.locator("[data-logo-version]");
    await expect(stage).toHaveAttribute("data-logo-version", phone ? "spotlight" : "open");
    await expect(intro.locator('[data-logo-version="curtain"], [class*="drape"], [class*="valance"]')).toHaveCount(0);
    await expect(intro.locator('[data-testid="logo-intro-haze"]')).toHaveCount(1);
    // The mark is built from the existing artwork files only.
    for (const src of ["/brand/v2/curtain.webp", "/brand/v2/gold.webp", "/brand/v2/bird1.webp", "/brand/v2/bird2.webp", "/brand/v2/bird3.webp"]) {
      await expect(intro.locator(`img[src="${src}"]`), src).toHaveCount(1);
    }
    await expect(intro.locator('[data-testid="logo-intro-wordmark"]')).toHaveAttribute("aria-label", "AforAudience");
    await expect(intro.locator('[data-testid="logo-intro-tagline"]')).toHaveText("Where Art Finds Its Crowd");
    // End state: wordmark and tagline faded in before the overlay fades out.
    await expect(stage).toHaveClass(/play/);
    await expect
      .poll(() => intro.locator('[data-testid="logo-intro-tagline"]').evaluate((el) => getComputedStyle(el).opacity), { timeout: 4_000, intervals: [100] })
      .toBe("1");
    // Gone by about 3 s after play (fade included); 5 s is the hard limit.
    await expect(intro).toHaveCount(0, { timeout: 5_000 });
  });

  // Gemini reference match (Hitesh, 12 Dec 16:31): lit theatre plate, then
  // the dark stage with the lamp beam, gold ring, logo in full colour (no
  // overlay on top), smaller wordmark: red A, gold "for", cream "Audience".
  test("intro matches the Gemini reference: plates, ring, full-colour logo, wordmark colours", async ({ page }) => {
    // Freeze the page's timers so the intro stays up while it is checked.
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1_000));
    await page.goto("/events?newlogo=1&intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro.locator("[data-logo-version]")).toHaveClass(/play/);
    await expect(intro.locator('[data-testid="logo-intro-haze"]')).toHaveCSS("background-image", /intro-theatre-lit\.webp/);
    await expect(intro.locator('[data-testid="logo-intro-stage"]')).toHaveCSS("background-image", /intro-stage-dark\.webp/);
    const ring = intro.locator('[data-testid="logo-intro-ring"] circle');
    await expect(ring).toHaveCount(1);
    // Jump every animation to its end: house lights down, ring drawn.
    await page.evaluate(() =>
      document.getAnimations().forEach((a) => {
        if (Number.isFinite(a.effect?.getComputedTiming().endTime as number)) a.finish();
      }),
    );
    await expect(intro.locator('[data-testid="logo-intro-stage"]')).toHaveCSS("opacity", "1");
    await expect(intro.locator('[data-testid="logo-intro-haze"]')).toHaveCSS("opacity", "0");
    await expect(ring).toHaveCSS("stroke-dashoffset", "0px");
    // Nothing light sits on top of the logo in the intro (it washed it out).
    for (const cls of ["sheen", "shimmer"]) {
      await expect(intro.locator(`[class*="${cls}"]`), cls).toHaveCSS("display", "none");
    }
    // Wordmark colours from the tokens.
    const colours = await intro.locator('[data-testid="logo-intro-wordmark"] span').evaluateAll((els) => els.map((e) => getComputedStyle(e).color));
    const tok = await page.evaluate(() => {
      const probe = document.createElement("i");
      document.body.appendChild(probe);
      const out = ["--afa-brand-mark", "--afa-amber", "--afa-cream"].map((v) => {
        probe.style.color = `var(${v})`;
        return getComputedStyle(probe).color;
      });
      probe.remove();
      return out;
    });
    expect(colours[0], "A in brand red").toBe(tok[0]);
    expect(colours.slice(1, 4), "for in gold").toEqual([tok[1], tok[1], tok[1]]);
    expect(new Set(colours.slice(4)), "Audience in cream").toEqual(new Set([tok[2]]));
    await expect(intro.locator('[data-testid="logo-intro-tagline"]')).toHaveCSS("color", tok[1]);
    // Smaller wordmark than the first cut (was ~77% of a 390 phone).
    const width = page.viewportSize()?.width ?? 1440;
    const box = await intro.locator('[data-testid="logo-intro-wordmark"]').boundingBox();
    expect(box && box.width / width, "wordmark width share").toBeLessThan(width < 760 ? 0.65 : 0.36);
  });

  test("intro final frame screenshot (logo exact, birds, lockup)", async ({ page }) => {
    // Freeze the page's timers so the intro does not close before the
    // screenshot; animations: "disabled" jumps the CSS to its final frame.
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1_000));
    await page.goto("/events?newlogo=1&intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro.locator("[data-logo-version]")).toHaveClass(/play/);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // The dust is random: hide its canvas (it is frozen and empty anyway).
    await intro.locator("canvas").evaluate((c) => ((c as HTMLElement).style.visibility = "hidden"));
    // Local `next dev` only: its issues badge is not part of the intro.
    await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => ((el as HTMLElement).style.display = "none")));
    const width = page.viewportSize()?.width ?? 1440;
    await expect(intro).toHaveScreenshot(`logo-intro-final-${width < 760 ? 390 : 1440}.png`, {
      animations: "disabled",
      maxDiffPixelRatio: 0.01,
    });
  });

  test("reduced motion: finished lockup at once, then it closes by itself", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/events?newlogo=1&intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro).toBeVisible();
    await expect(intro.locator('[data-testid="logo-intro-tagline"]')).toHaveCSS("opacity", "1");
    await expect(intro.locator('[data-testid="logo-intro-haze"]')).toHaveCSS("opacity", "0");
    await expect(intro.locator('img[src="/brand/v2/bird1.webp"]').locator("..")).toHaveCSS("opacity", "1");
    // Final frame: dark stage and the gold ring already drawn.
    await expect(intro.locator('[data-testid="logo-intro-stage"]')).toHaveCSS("opacity", "1");
    await expect(intro.locator('[data-testid="logo-intro-ring"] circle')).toHaveCSS("stroke-dashoffset", "0px");
    await expect(intro).toHaveCount(0, { timeout: 3_000 });
  });

  test("?newlogo=0 turns it off again", async ({ page, context }) => {
    await page.goto("/events?newlogo=1");
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    await page.goto("/events?newlogo=0");
    await expect(page.locator(mark)).toHaveCount(0);
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "afa_newlogo")).toBeUndefined();
  });

  // Round 2 (Hitesh, 6 Dec): footer + auth spots, server-side favicon.
  test("?newlogo=1: the footer shows the v2 mark", async ({ page }) => {
    await page.goto("/?newlogo=1");
    const footerMark = page.locator(`${mark}[data-spot="footer"]`);
    await footerMark.scrollIntoViewIfNeeded();
    await expect(footerMark).toBeVisible();
    await expect(footerMark).toHaveAttribute("src", "/brand/v2/mark-96.png");
  });

  test("?newlogo=1: login and register show the v2 mark (form at 390, brand panel at 1440)", async ({ page }) => {
    for (const [path, spot] of [["/login", "login"], ["/register", "register"]] as const) {
      await page.goto(`${path}?newlogo=1`);
      // 390: the mark above the form; 1440: the form's wordmark is lg:hidden, the brand panel shows it.
      const shown = page.locator(`${mark}[data-spot="${spot}"]:visible, ${mark}[data-spot="auth-panel"]:visible`).first();
      await expect(shown, path).toBeVisible();
      await expect(shown, path).toHaveAttribute("src", "/brand/v2/mark-96.png");
    }
  });

  test("with no flag, footer and login show no v2 mark", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(mark)).toHaveCount(0);
    await page.goto("/login");
    await expect(page.locator(mark)).toHaveCount(0);
  });

  test("/favicon-32x32.png: v2 bytes (no-store) with the cookie, the current icon without it", async ({ page, context, baseURL }) => {
    const v2 = readFileSync("public/brand/v2/favicon-32.png");
    const current = readFileSync("public/favicon-32x32.png");

    const off = await page.request.get("/favicon-32x32.png");
    expect(off.ok()).toBeTruthy();
    expect(Buffer.compare(await off.body(), current)).toBe(0);

    const url = new URL(baseURL ?? "http://localhost:3000");
    await context.addCookies([{ name: "afa_newlogo", value: "1", domain: url.hostname, path: "/" }]);
    for (const [path, file] of [["/favicon-32x32.png", v2], ["/favicon-16x16.png", readFileSync("public/brand/v2/favicon-16.png")], ["/apple-touch-icon.png", readFileSync("public/brand/v2/apple-touch-180.png")]] as const) {
      const on = await page.request.get(path);
      expect(on.ok(), path).toBeTruthy();
      expect(Buffer.compare(await on.body(), file), path).toBe(0);
      expect(on.headers()["cache-control"], path).toContain("no-store");
    }
  });
});
