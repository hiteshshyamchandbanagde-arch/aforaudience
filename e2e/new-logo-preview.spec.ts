import { readFileSync } from "node:fs";
import type { Locator } from "@playwright/test";
import { test, expect } from "./helpers/test";

/**
 * New-logo switch (Hitesh, 6 Dec 2026). The v2 logo (gold arch,
 * terracotta curtains, three birds) is the DEFAULT since 13 Dec 2026;
 * ?newlogo=0 (cookie afa_newlogo=0) falls back to the old header/intro/
 * loader, ?newlogo=1 clears that cookie. Runs at 390 (mobile-chrome) and 1440 (chromium-desktop).
 * Unit side: scripts/new-logo-preview.test.ts. Read-only (the cookie is
 * per test context). Screenshot baselines only for the intro's final
 * frame (House lights down, Hitesh 12 Dec 2026), at 390 and 1440.
 *
 * Playwright sets navigator.webdriver, so the intro only plays here
 * because the URL carries intro=force.
 */

const mark = '[data-testid="new-logo-mark"]';

test.describe("new-logo preview switch", () => {
  test("with no flag the new logo is ON: v2 mark, no cookie, no intro under automation", async ({ page, context }) => {
    await page.goto("/events");
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    await expect(page.locator(mark).first()).toHaveAttribute("src", "/brand/v2/mark-96.png");
    // navigator.webdriver without intro=force: the intro and its cover stay off.
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0);
    await expect(page.locator("#afa-logo-cover")).toBeHidden();
    // The old typewriter splash stays hidden too (LogoIntro replaces it).
    await expect(page.locator("#intro-splash")).toBeHidden();
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === "afa_newlogo")).toBeUndefined();
  });

  test("intro=force (no newlogo flag) shows the intro, Skip closes it, header shows the v2 mark", async ({ page, context }) => {
    await page.goto("/events?intro=force");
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

    // No runtime favicon swap any more (default icon files are the new art).
    await expect(page.locator('link[data-afa-newlogo="1"]')).toHaveCount(0);

    // ON by default on the next page too; no cookie is needed for that.
    expect((await context.cookies()).find((c) => c.name === "afa_newlogo")).toBeUndefined();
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

  test("?newlogo=0 falls back to the old logo, the cookie keeps it, ?newlogo=1 restores the default", async ({ page, context }) => {
    const cookie = async () => (await context.cookies()).find((c) => c.name === "afa_newlogo")?.value;
    await page.goto("/events");
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    await page.goto("/events?newlogo=0");
    await expect(page.locator(mark)).toHaveCount(0);
    await expect.poll(cookie).toBe("0");
    // Next page without a flag: still the old logo (cookie afa_newlogo=0).
    await page.goto("/events");
    await expect(page.locator(mark)).toHaveCount(0);
    // ?newlogo=1 clears the fallback cookie: back to the default.
    await page.goto("/events?newlogo=1");
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    await expect.poll(cookie).toBeUndefined();
  });

  // Round 2 (Hitesh, 6 Dec): footer + auth spots, server-side favicon.
  test("no flag: the footer shows the v2 mark", async ({ page }) => {
    await page.goto("/");
    const footerMark = page.locator(`${mark}[data-spot="footer"]`);
    await footerMark.scrollIntoViewIfNeeded();
    await expect(footerMark).toBeVisible();
    await expect(footerMark).toHaveAttribute("src", "/brand/v2/mark-96.png");
  });

  test("no flag: login and register show the v2 mark (form at 390, brand panel at 1440)", async ({ page }) => {
    for (const [path, spot] of [["/login", "login"], ["/register", "register"]] as const) {
      await page.goto(path);
      // 390: the mark above the form; 1440: the form's wordmark is lg:hidden, the brand panel shows it.
      const shown = page.locator(`${mark}[data-spot="${spot}"]:visible, ${mark}[data-spot="auth-panel"]:visible`).first();
      await expect(shown, path).toBeVisible();
      await expect(shown, path).toHaveAttribute("src", "/brand/v2/mark-96.png");
    }
  });

  test("?newlogo=0: footer and login show no v2 mark", async ({ page }) => {
    await page.goto("/?newlogo=0");
    await expect(page.locator(mark)).toHaveCount(0);
    await page.goto("/login?newlogo=0");
    await expect(page.locator(mark)).toHaveCount(0);
  });

  // 13 Dec 2026: the proxy icon rewrite is gone. A leftover preview cookie
  // (afa_newlogo=1) or the fallback cookie (=0) gets the same default
  // icon bytes, which are the newmark art.
  test("icon URLs serve the newmark art whatever the afa_newlogo cookie says", async ({ page, context, baseURL }) => {
    const url = new URL(baseURL ?? "http://localhost:3000");
    const want: Array<[string, Buffer]> = [
      ["/favicon-32x32.png", readFileSync("public/brand/newmark/favicon-32.png")],
      ["/favicon-16x16.png", readFileSync("public/brand/newmark/favicon-16.png")],
      ["/apple-touch-icon.png", readFileSync("public/brand/newmark/apple-touch-icon.png")],
    ];
    for (const value of [null, "1", "0"]) {
      await context.clearCookies();
      if (value) await context.addCookies([{ name: "afa_newlogo", value, domain: url.hostname, path: "/" }]);
      for (const [path, file] of want) {
        const res = await page.request.get(path);
        expect(res.ok(), `${path} cookie=${value}`).toBeTruthy();
        expect(Buffer.compare(await res.body(), file), `${path} cookie=${value}`).toBe(0);
      }
    }
  });
});

// Header lockup clean-up (Hitesh, 12 Dec): with the new logo ON (default
// since 13 Dec; ?newlogo=1 below just clears any fallback cookie) the header
// shows the arch mark (2.1em) + a plain one-colour "AforAudience" (no red
// first "A", which read as "A AforAudience"), no tagline, same header
// height. Fallback OFF (?newlogo=0) is the old header. Home header: HomeHeader at 1440,
// MobileTopBar below 1024 px.
test.describe("new-logo preview: header lockup", () => {
  const headerOf = (page: import("@playwright/test").Page, isMobile: boolean) =>
    page.locator(isMobile ? "[data-afa-top-bar]" : "header.home-header-root").first();

  async function headerHeight(page: import("@playwright/test").Page, isMobile: boolean) {
    // The right-side controls (session, account pill) settle after load:
    // read until two reads 500 ms apart agree, so ON and OFF compare like
    // for like. (networkidle never settles on a polling page.)
    let prev = -1;
    await expect
      .poll(async () => {
        const box = await headerOf(page, isMobile).boundingBox();
        const h = box ? box.height : -1;
        const same = h > 0 && h === prev;
        prev = h;
        return same;
      }, { intervals: [500], message: "home header height settles" })
      .toBe(true);
    return prev;
  }

  // The wordmark's first "A" is its own span in --afa-brand-mark red.
  async function expectRedA(header: Locator) {
    const a = header.locator('[data-testid="brand-wordmark-a"]');
    await expect(a).toHaveText("A");
    await expect(a).toBeVisible();
    expect(
      await a.evaluate((el) => getComputedStyle(el).color),
      "first A is --afa-brand-mark",
    ).toBe(await a.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--afa-brand-mark)";
      el.appendChild(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    }));
  }

  test("ON: mark + red-A wordmark, no tagline, header height unchanged", async ({ page, isMobile }) => {
    await page.goto("/?newlogo=0");
    const header = headerOf(page, isMobile);
    await expect(header).toBeVisible();
    const offHeight = await headerHeight(page, isMobile);

    await page.goto("/?newlogo=1");
    await expect(header.locator(`${mark}[data-spot="header"]`)).toBeVisible();
    const wordmark = header.locator('[data-testid="brand-wordmark"]');
    await expect(wordmark).toHaveText("AforAudience");
    // Red first "A" back (Hitesh, 12 Dec: "miss the red A"), same as OFF.
    await expectRedA(header);
    await expect(header.getByText("Where Art Finds Its Crowd")).toHaveCount(0);

    // Larger mark: 2.1em of the wordmark's font size (15px phone, 22px desktop).
    const markBox = await header.locator(`${mark}[data-spot="header"]`).boundingBox();
    expect(markBox!.height, "mark is about 2.1em tall").toBeGreaterThan(isMobile ? 29 : 43);
    expect(markBox!.height, "mark stays within the 96 px file's 2x range").toBeLessThanOrEqual(48);

    expect(Math.abs((await headerHeight(page, isMobile)) - offHeight), "header height ON vs OFF").toBeLessThanOrEqual(1);
  });

  test("OFF (?newlogo=0 fallback): old header (red first A, tagline at 1440, no v2 mark)", async ({ page, isMobile }) => {
    await page.goto("/?newlogo=0");
    const header = headerOf(page, isMobile);
    await expect(header).toBeVisible();
    await expect(header.locator(mark)).toHaveCount(0);
    await expect(header.locator('[data-testid="brand-wordmark"]')).toHaveText("AforAudience");
    await expectRedA(header);
    if (!isMobile) await expect(header.getByText("Where Art Finds Its Crowd")).toBeVisible();
  });

  // Both projects: at 320 px the phone top bar is the header in each.
  test("ON (no flag), phone under 360 px: mark only, wordmark kept for screen readers", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/");
    const header = headerOf(page, true);
    await expect(header.locator(`${mark}[data-spot="header"]`)).toBeVisible();
    const wordmark = header.locator('[data-testid="brand-wordmark"]');
    await expect(wordmark).toHaveText("AforAudience");
    const w = await wordmark.boundingBox();
    expect(w ? w.width : 0, "wordmark visually hidden").toBeLessThanOrEqual(1);
    await expect(header.getByRole("link", { name: "AforAudience" }).first()).toBeAttached();
  });

  // Baselines: the header lockup is the thing Hitesh judged by eye, so a
  // pixel check guards it. Only the logo link is shot (no session- or
  // city-dependent controls, no env badge), to keep it stable.
  test("ON: header lockup screenshot", async ({ page, isMobile }) => {
    await page.goto("/?newlogo=1");
    const header = headerOf(page, isMobile);
    // The lockup only (mark + wordmark, including the mark's overhang),
    // without the QA env badge: a clip around both boxes.
    const m = header.locator(`${mark}[data-spot="header"]`);
    await expect(m).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const w = header.locator('[data-testid="brand-wordmark"]');
    // The lockup moves 1.5 px down about 1 s after load at 1440 (the right
    // side controls settle): take the clip only once two reads 500 ms
    // apart agree, or the shot lands at a sub-pixel offset from the baseline.
    let prev = "";
    await expect
      .poll(async () => {
        const now = JSON.stringify([await m.boundingBox(), await w.boundingBox()]);
        const same = now === prev;
        prev = now;
        return same;
      }, { intervals: [500], message: "lockup position settles" })
      .toBe(true);
    const mb = (await m.boundingBox())!;
    const wb = (await w.boundingBox())!;
    const x = Math.floor(Math.min(mb.x, wb.x)) - 4;
    const y = Math.floor(Math.min(mb.y, wb.y)) - 4;
    const clip = { x, y, width: Math.ceil(Math.max(mb.x + mb.width, wb.x + wb.width)) + 4 - x, height: Math.ceil(Math.max(mb.y + mb.height, wb.y + wb.height)) + 4 - y };
    // At 390 the mark's overhang reaches the location chip's row ("…" while
    // it loads, then "Set location ▾"): city-dependent, so it is masked.
    const chip = header.getByRole("button", { name: /▾|…/ });
    await expect(page).toHaveScreenshot(`header-lockup-${isMobile ? 390 : 1440}.png`, { clip, mask: [chip], maxDiffPixelRatio: 0.02 });
  });
});

// Intro sound (GEN-2612-003, Hitesh 15 Dec 2026): muted by default (the
// MP3 is not even fetched), a speaker button next to Skip turns it on and
// replays the intro once with sound, the choice is kept in localStorage
// (afa_logo_intro_sound). HTMLMediaElement play/pause are stubbed here, so
// no sound plays; the stubs record the calls and fire "playing" like a real
// start. Sync with the real file: "new-logo intro sound, real audio" below.
// Unit side (800 ms wait, 80 ms drift, stored-choice parsing, file size):
// scripts/new-logo-preview.test.ts.
test.describe("new-logo intro sound", () => {
  const SOUND = "/brand/v2/intro-sound.mp3";
  const KEY = "afa_logo_intro_sound";
  type Media = { plays: number; pauses: number; reject: boolean };

  async function stubMedia(page: import("@playwright/test").Page, opts: { reject?: boolean; stored?: string } = {}) {
    await page.addInitScript(({ reject, stored, key }) => {
      const w = window as unknown as { __afaMedia: Media };
      w.__afaMedia = { plays: 0, pauses: 0, reject: !!reject };
      HTMLMediaElement.prototype.play = function () {
        w.__afaMedia.plays++;
        if (w.__afaMedia.reject) return Promise.reject(new DOMException("blocked", "NotAllowedError"));
        setTimeout(() => this.dispatchEvent(new Event("playing")), 0);
        return Promise.resolve();
      };
      HTMLMediaElement.prototype.pause = function () {
        w.__afaMedia.pauses++;
      };
      if (stored) localStorage.setItem(key, stored);
    }, { reject: opts.reject, stored: opts.stored, key: KEY });
    const requests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes(SOUND)) requests.push(r.url());
    });
    return requests;
  }
  const media = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { __afaMedia: Media }).__afaMedia);
  const stored = (page: import("@playwright/test").Page) => page.evaluate((k) => localStorage.getItem(k), KEY);

  test("muted by default: no MP3 request, Skip keeps focus, button 44 px beside Skip, clear of the lockup", async ({ page }) => {
    const requests = await stubMedia(page);
    const own = page.viewportSize() ?? { width: 1440, height: 900 };
    for (const width of [360, own.width]) {
      await page.setViewportSize({ width, height: own.height });
      await page.goto("/events?intro=force");
      const intro = page.locator('[data-testid="logo-intro"]');
      await expect(intro).toBeVisible();
      const sound = page.locator('[data-testid="logo-intro-sound"]');
      const skip = page.locator('[data-testid="logo-intro-skip"]');
      await expect(sound).toHaveAttribute("aria-pressed", "false");
      await expect(sound).toHaveAccessibleName("Turn sound on");
      await expect(skip).toBeFocused();
      const sb = (await sound.boundingBox())!;
      const kb = (await skip.boundingBox())!;
      const lb = (await intro.locator('[class*="lock"]').first().boundingBox())!;
      expect(sb.width >= 44 && sb.height >= 44, `${width}: sound button >= 44 px`).toBeTruthy();
      const apart = (a: typeof sb, b: typeof sb) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart(sb, kb), `${width}: sound button clear of Skip`).toBeTruthy();
      expect(apart(sb, lb), `${width}: sound button clear of the lockup`).toBeTruthy();
      expect(Math.abs(sb.height - kb.height), `${width}: same height as Skip`).toBeLessThanOrEqual(1);
      await expect(intro).toHaveCount(0, { timeout: 6_000 });
    }
    expect(requests, "no request for the MP3 while muted").toEqual([]);
    expect((await media(page)).plays).toBe(0);
    expect(await stored(page)).toBeNull();
  });

  test("tap: plays, fetches the MP3, replays the intro once, stores on; natural close ends the sound", async ({ page }) => {
    const requests = await stubMedia(page);
    await page.goto("/events?intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    const stage = intro.locator("[data-logo-version]");
    await expect(stage).toHaveClass(/play/);
    await stage.evaluate((el) => el.setAttribute("data-first-run", "1"));
    const sound = page.locator('[data-testid="logo-intro-sound"]');
    await sound.click();
    // The click did not bubble to the overlay (which would close it).
    await expect(intro).toBeVisible();
    await expect(sound).toHaveAttribute("aria-pressed", "true");
    await expect(sound).toHaveAccessibleName("Turn sound off");
    // Restarted: the stage was remounted, playing from the start.
    await expect(stage).toHaveClass(/play/);
    await expect(intro.locator("[data-first-run]")).toHaveCount(0);
    await expect.poll(() => requests.length, { message: "MP3 requested after the tap" }).toBeGreaterThan(0);
    await expect.poll(async () => (await media(page)).plays).toBeGreaterThan(0);
    expect(await stored(page)).toBe("on");
    // Natural close: the sound ends with the overlay (GEN-2612-003 sync fix,
    // 15 Dec: it used to ring out, which put the wings on the landing page).
    const pausesBefore = (await media(page)).pauses;
    await expect(intro).toHaveCount(0, { timeout: 6_000 });
    expect((await media(page)).pauses, "natural close stops the sound").toBeGreaterThan(pausesBefore);
  });

  test("second tap mutes (no second replay, stores off); Skip stops the sound at once", async ({ page }) => {
    await stubMedia(page);
    await page.goto("/events?intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    const sound = page.locator('[data-testid="logo-intro-sound"]');
    await expect(intro.locator("[data-logo-version]")).toHaveClass(/play/);
    await intro.locator("[data-logo-version]").evaluate((el) => el.setAttribute("data-first-run", "1"));
    await sound.click();
    await expect(sound).toHaveAttribute("aria-pressed", "true");
    // The replay starts when the audio starts (stub: right away).
    await expect(intro.locator("[data-first-run]")).toHaveCount(0);
    await intro.locator("[data-logo-version]").evaluate((el) => el.setAttribute("data-replay", "1"));
    let pauses = (await media(page)).pauses;
    await sound.click();
    await expect(sound).toHaveAttribute("aria-pressed", "false");
    expect((await media(page)).pauses, "mute pauses at once").toBeGreaterThan(pauses);
    expect(await stored(page)).toBe("off");
    // On again: sound only, the intro is not restarted a second time.
    await sound.click();
    await expect(sound).toHaveAttribute("aria-pressed", "true");
    await expect(intro.locator("[data-replay]")).toHaveCount(1);
    expect(await stored(page)).toBe("on");
    pauses = (await media(page)).pauses;
    await page.locator('[data-testid="logo-intro-skip"]').click();
    expect((await media(page)).pauses, "Skip pauses at once").toBeGreaterThan(pauses);
    await expect(intro).toHaveCount(0);
  });

  test("stored on: tries sound by itself; a blocked play() leaves the button off, keeps the choice, intro still closes", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && /NotAllowedError|\bplay\(\)|intro-sound/.test(m.text())) errors.push(m.text());
    });
    const requests = await stubMedia(page, { reject: true, stored: "on" });
    await page.goto("/events?intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro).toBeVisible();
    await expect.poll(async () => (await media(page)).plays, { message: "play() tried without a tap" }).toBeGreaterThan(0);
    expect(requests.length, "MP3 fetched for the remembered choice").toBeGreaterThan(0);
    await expect(page.locator('[data-testid="logo-intro-sound"]')).toHaveAttribute("aria-pressed", "false");
    expect(await stored(page)).toBe("on");
    await expect(intro).toHaveCount(0, { timeout: 6_000 });
    expect(errors, "no error logged for a blocked play()").toEqual([]);
  });

  test("reduced motion: no sound button, no sound", async ({ page }) => {
    const requests = await stubMedia(page, { stored: "on" });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/events?intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro).toBeVisible();
    await expect(page.locator('[data-testid="logo-intro-sound"]')).toHaveCount(0);
    await expect(intro).toHaveCount(0, { timeout: 3_000 });
    expect((await media(page)).plays).toBe(0);
    expect(requests).toEqual([]);
  });
});

// Intro sound sync (GEN-2612-003 fix, Hitesh 15 Dec 2026: on his phone the
// sound lagged and the birds played on the landing page). Real Chromium,
// the real MP3, default autoplay policy, a real click. The page's own
// play() is only wrapped to note when the audio really starts ("playing")
// and the stage's remount is watched, so the replay start is measured.
test.describe("new-logo intro sound, real audio", () => {
  const SOUND = "/brand/v2/intro-sound.mp3";
  type Probe = { tapAt: number; playing: number[]; remountAt: number; overlayGoneAt: number; drift: number[] };
  type W = { __afaProbe: Probe; __afaEl: HTMLMediaElement | null; __afaStage: Element | null };

  async function probe(page: import("@playwright/test").Page, delayMs = 0) {
    if (delayMs) {
      await page.route(`**${SOUND}*`, async (route) => {
        await new Promise((r) => setTimeout(r, delayMs));
        await route.continue();
      });
    }
    await page.addInitScript(() => {
      const w = window as unknown as W;
      w.__afaProbe = { tapAt: 0, playing: [], remountAt: 0, overlayGoneAt: 0, drift: [] };
      w.__afaEl = null;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (w.__afaEl !== this) {
          w.__afaEl = this;
          this.addEventListener("playing", () => w.__afaProbe.playing.push(performance.now()));
        }
        return play.call(this);
      };
      document.addEventListener("click", () => (w.__afaProbe.tapAt ||= performance.now()), true);
    });
    await page.goto("/events?intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro.locator("[data-logo-version]")).toHaveClass(/play/);
    // Watch for the replay's new stage and for the overlay going away.
    await page.evaluate(() => {
      const w = window as unknown as W;
      const first = document.querySelector("[data-logo-version]");
      new MutationObserver(() => {
        const cur = document.querySelector("[data-logo-version]");
        if (!w.__afaProbe.remountAt && cur && cur !== first) {
          w.__afaProbe.remountAt = performance.now();
          w.__afaStage = cur;
        }
        if (!w.__afaProbe.overlayGoneAt && !document.querySelector('[data-testid="logo-intro"]')) w.__afaProbe.overlayGoneAt = performance.now();
      }).observe(document.body, { childList: true, subtree: true });
    });
    return intro;
  }
  const read = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as W).__afaProbe);
  const audioState = (page: import("@playwright/test").Page) =>
    page.evaluate(() => {
      const a = (window as unknown as W).__afaEl;
      return a ? { paused: a.paused, time: a.currentTime } : null;
    });

  test("slow MP3 (500 ms): the replay starts only once the audio really starts", async ({ page }) => {
    const intro = await probe(page, 500);
    await page.locator('[data-testid="logo-intro-sound"]').click();
    await expect.poll(async () => (await read(page)).remountAt, { message: "replay started" }).toBeGreaterThan(0);
    const p = await read(page);
    expect(p.playing.length, "audio started").toBeGreaterThan(0);
    expect(p.remountAt - p.tapAt, "the replay waited for the delayed MP3").toBeGreaterThanOrEqual(450);
    expect(p.remountAt, "replay after the audio started").toBeGreaterThanOrEqual(p.playing[0] - 5);
    expect(p.remountAt - p.playing[0], "replay right after the audio started").toBeLessThan(150);
    await expect(intro).toBeVisible();
    await expect(intro).toHaveCount(0, { timeout: 6_000 });
  });

  test("very slow MP3 (3 s): the intro still closes on time and no sound plays after it is gone", async ({ page }) => {
    const intro = await probe(page, 3_000);
    await page.locator('[data-testid="logo-intro-sound"]').click();
    // The replay starts anyway after 800 ms; the intro is gone within 800 + 2600 + 400 ms (+ slack).
    await expect.poll(async () => (await read(page)).remountAt, { message: "replay started after the 800 ms wait" }).toBeGreaterThan(0);
    let p = await read(page);
    expect(p.remountAt - p.tapAt, "replay did not wait for the audio past 800 ms").toBeLessThan(1_100);
    await expect(intro).toHaveCount(0, { timeout: 5_000 });
    p = await read(page);
    expect(p.overlayGoneAt - p.tapAt, "intro closed on time").toBeLessThan(4_600);
    // Give the late MP3 time to arrive, then check nothing plays.
    await page.waitForTimeout(1_000);
    const a = await audioState(page);
    if (a) expect(a.paused, "no sound after the overlay is gone").toBe(true);
    p = await read(page);
    expect(p.playing.filter((t) => t > p.overlayGoneAt), "no audio start after the overlay is gone").toEqual([]);
  });

  test("audio position = animation time (within 150 ms), paused once the overlay is gone", async ({ page }) => {
    const intro = await probe(page);
    await page.locator('[data-testid="logo-intro-sound"]').click();
    await expect.poll(async () => (await read(page)).remountAt).toBeGreaterThan(0);
    for (const at of [600, 1_200, 1_800, 2_300]) {
      await page.waitForFunction((t) => performance.now() - (window as unknown as W).__afaProbe.remountAt >= t, at);
      await page.evaluate(() => {
        const w = window as unknown as W;
        const a = w.__afaEl;
        if (!a || a.paused) return;
        // Animation time: the stage's CSS animations all start at its mount.
        const anims = w.__afaStage?.getAnimations({ subtree: true }) ?? [];
        const t = anims.length ? Math.max(...anims.map((x) => Number(x.currentTime ?? 0))) : performance.now() - w.__afaProbe.remountAt;
        w.__afaProbe.drift.push(Math.round(a.currentTime * 1000 - t));
      });
    }
    const p = await read(page);
    const worst = Math.max(...p.drift.map(Math.abs));
    test.info().annotations.push({ type: "intro-sound-drift-ms", description: `${p.drift.join(", ")} (worst ${worst})` });
    console.log(`intro sound drift (audio - animation), ms: ${p.drift.join(", ")}; worst ${worst}`);
    expect(p.drift.length, "audio was playing at every sample").toBe(4);
    expect(worst, "audio within 150 ms of the animation").toBeLessThanOrEqual(150);
    await expect(intro).toHaveCount(0, { timeout: 5_000 });
    expect((await audioState(page))?.paused, "paused once the overlay is gone").toBe(true);
  });
});
