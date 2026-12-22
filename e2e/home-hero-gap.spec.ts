import { test, expect } from "./helpers/test";
import type { Page } from "@playwright/test";
import { authFile } from "./helpers/personas";
import { PHONE, useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-058 (22 Dec 2026) - on a phone the home hero showed a ~half-screen
 * empty dark block between the header and the "LIVE, RIGHT NOW" line. Cause:
 * the hero reserved 128px of top padding for HomeHeader (which floats over
 * the hero only at lg+, and is display:none on a phone where the in-flow
 * mobile top bar sits above it instead) and centred its copy in a 100svh
 * box, so the copy started ~220px below the header with nothing in between.
 *
 * At 390 the hero's first line of copy (live tag, or the h1 when no city is
 * live) must start within 120px of the bottom of the header and within the
 * first 45% of the viewport. At 1440 the desktop layout is unchanged: the
 * hero still fills the viewport. Signed out and signed in as an organiser.
 * Nothing is written.
 */

async function heroGap(page: Page) {
  await page.goto("/");
  const hero = page.locator("main > section").first();
  await expect(hero.locator("h1")).toBeVisible();
  return hero.evaluate((section) => {
    const first = (section.querySelector("[data-testid=hero-live-tag]") ?? section.querySelector("h1")) as HTMLElement;
    const sectionTop = section.getBoundingClientRect().top + window.scrollY;
    const firstTop = first.getBoundingClientRect().top + window.scrollY;
    return { sectionTop, firstTop, gap: firstTop - sectionTop, sectionHeight: section.getBoundingClientRect().height };
  });
}

for (const who of ["signed out", "organiser"] as const) {
  test.describe(`home hero, ${who}`, () => {
    test.use({ storageState: who === "organiser" ? authFile("omkar") : { cookies: [], origins: [] } });

    test("no empty block above the hero copy on a phone; desktop hero unchanged", async ({ page, isMobile }) => {
      await useRuleViewport(page, isMobile);
      const m = await heroGap(page);
      if (isMobile) {
        expect(m.gap, `empty space between header and hero copy (${JSON.stringify(m)})`).toBeLessThanOrEqual(120);
        expect(m.firstTop, "hero copy starts within the first 45% of the screen").toBeLessThanOrEqual(PHONE.height * 0.45);
        await page.screenshot({ path: test.info().outputPath("home-hero-390.png") });
      } else {
        expect(m.sectionHeight, "desktop hero still fills the viewport").toBeGreaterThanOrEqual(900);
        expect(m.gap, "desktop keeps room for the floating header").toBeGreaterThanOrEqual(120);
      }
    });
  });
}
