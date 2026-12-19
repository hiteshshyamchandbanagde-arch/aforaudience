import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2609-064 - the intro splash in src/app/layout.tsx must not cause a
 * hydration warning. Its inline scripts change the splash / new-logo
 * cover before React hydrates; React's dev build compared those
 * wrappers' live innerHTML with the server string and logged "did not
 * match". Fixed with suppressHydrationWarning on exactly those wrappers
 * (and <body>, whose overflow the old splash sets).
 *
 * Loads "/" three ways, at 390 and 1440: plain (automation skips the
 * intro), ?intro=force (the new-logo cover + LogoIntro play) and
 * ?newlogo=0 (the old typed splash plays: it doesn't skip automation).
 * Fails on any console message or page error mentioning hydration, a
 * "did not match", or React's minified hydration errors (#418/#423/#425,
 * what a production build logs instead). Reads only, writes nothing.
 */

const HYDRATION = /hydrat|did not match|Minified React error #(418|423|425)\b/i;

function collectHydrationNoise(page: Page) {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (HYDRATION.test(m.text())) seen.push(`${m.type()}: ${m.text().slice(0, 300)}`);
  });
  page.on("pageerror", (e) => {
    if (HYDRATION.test(e.message)) seen.push(`pageerror: ${e.message.slice(0, 300)}`);
  });
  return seen;
}

for (const [label, path] of [
  ["plain", "/"],
  ["new-logo intro forced", "/?intro=force"],
  ["old splash (newlogo=0)", "/?newlogo=0"],
] as const) {
  test(`[BUG-2609-064] home, ${label}: no hydration warning`, async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const noise = collectHydrationNoise(page);
    if (path === "/?newlogo=0") {
      // The suite's fixture marks the intro as already seen
      // (helpers/first-visit.ts sets sessionStorage introShown), which
      // makes the old splash skip itself. Take that one flag back off,
      // after the fixture's script runs and before the page's, so the
      // splash really plays here.
      await page.addInitScript(() => {
        try {
          window.sessionStorage.removeItem("introShown");
        } catch {
          // about:blank has no storage.
        }
      });
    }
    await page.goto(path);
    await expect(page.locator("main").first()).toBeVisible();
    // React logs hydration problems while hydrating, right after load.
    await page.waitForLoadState("load");
    if (path === "/?newlogo=0") {
      // The old splash really played (so the case is exercised), then hid.
      await expect(page.locator("#intro-letters .intro-letter")).toHaveCount("AforAudience".length);
      await expect(page.locator("#intro-splash")).toBeHidden({ timeout: 10_000 });
    } else {
      // Give hydration a moment past load (the splash case above already waits ~3 s).
      await page.waitForTimeout(1_500);
    }
    expect(noise, "no hydration warnings in the console").toEqual([]);
  });
}
