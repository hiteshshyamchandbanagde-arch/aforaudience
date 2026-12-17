import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { PHONE, DESKTOP } from "./helpers/viewports";

/**
 * #816 fix-up (e2e run 49295072148): with the new logo ON by default, the
 * 390-wide top bar's lockup (2.1em mark + gap + 15px wordmark, ~147px)
 * squeezed the search box to 52px (top-bar-city-label.mobile.spec.ts needs
 * >= 80). At <= 400 px the lockup is now compact (wordmark at
 * --afa-text-small, small gap, no mark overhang onto the chip row, no chip
 * indent). Above 400 px (Pixel 7 is 412) and the ?newlogo=0 fallback are
 * unchanged, and so is the 1440 header.
 *
 * Read-only: a guest page, the newlogo cookie lives in this test's context.
 */

const MIN_SEARCH_WIDTH = 80;
const markSel = '[data-testid="new-logo-mark"][data-spot="header"]';

async function topBar(page: Page, url: string) {
  await page.goto(url);
  const bar = page.locator("[data-afa-top-bar]").first();
  await expect(bar).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return bar;
}

const px = (page: Page, sel: string, prop: string) =>
  page.locator(sel).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

test("[#816] 390, new logo ON: compact lockup leaves the search box >= 80px, mark clear of the chip", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const bar = await topBar(page, "/?newlogo=1");
  const mark = bar.locator(markSel);
  await expect(mark).toBeVisible();
  const wordmark = bar.locator('[data-testid="brand-wordmark"]');
  await expect(wordmark).toBeVisible();
  await expect(wordmark).toHaveText("AforAudience");

  // Signed out, the right side (Sign in + Sign up) renders only once the
  // session check settles; measure after that, the narrowest moment.
  await expect(bar.getByRole("link", { name: /sign\s*up/i })).toBeVisible();
  await expect(bar.getByRole("link", { name: /sign\s*in/i })).toBeVisible();
  const search = bar.getByRole("searchbox");
  expect((await search.boundingBox())!.width, "search box width at 390").toBeGreaterThanOrEqual(MIN_SEARCH_WIDTH);

  // The mark (2.1em of the smaller wordmark) does not reach the chip row,
  // which now starts flush with the mark instead of indented past it.
  const chip = bar.getByRole("button", { name: /▾|…/ }).first();
  const m = (await mark.boundingBox())!;
  const c = (await chip.boundingBox())!;
  expect(m.y + m.height, "mark bottom vs chip top").toBeLessThanOrEqual(c.y + 0.5);
  expect(m.height, "mark still about 2.1em of 12px").toBeGreaterThan(23);

  // The chip still never runs wider than the logo link above it.
  const link = (await bar.getByRole("link").first().boundingBox())!;
  expect(c.width).toBeLessThanOrEqual(link.width + 1);
});

test("[#816] 390: header height is the same with the new logo ON and the ?newlogo=0 fallback", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const off = await topBar(page, "/?newlogo=0");
  await expect(off.locator('[data-testid="new-logo-mark"]')).toHaveCount(0);
  // Fallback lockup unchanged: wordmark at --afa-text-body-lg (15px).
  expect(await px(page, '[data-afa-top-bar] [data-testid="brand-wordmark"]', "font-size")).toBe("15px");
  const offH = (await off.boundingBox())!.height;

  const on = await topBar(page, "/?newlogo=1");
  await expect(on.locator(markSel)).toBeVisible();
  expect(await px(page, '[data-afa-top-bar] [data-testid="brand-wordmark"]', "font-size")).toBe("12px");
  await expect
    .poll(async () => Math.abs((await on.boundingBox())!.height - offH), { message: "top bar height ON vs OFF" })
    .toBeLessThanOrEqual(1);
});

test("[#816] 412 (above 400): the full phone lockup is unchanged", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  const bar = await topBar(page, "/?newlogo=1");
  await expect(bar.locator(markSel)).toBeVisible();
  expect(await px(page, '[data-afa-top-bar] [data-testid="brand-wordmark"]', "font-size")).toBe("15px");
  // 2.1em mark with -0.4em block margins, 8px gap.
  expect(await px(page, `[data-afa-top-bar] ${markSel}`, "margin-top")).toBe("-6px");
  expect(await px(page, `[data-afa-top-bar] ${markSel}`, "margin-inline-end")).toBe("8px");
});

test("[#816] 1440: the desktop header mark is unchanged", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/?newlogo=1");
  const mark = page.locator(`header.home-header-root ${markSel}`).first();
  await expect(mark).toBeVisible();
  await expect(page.locator("[data-afa-top-bar]").first()).toBeHidden();
  const fontSize = parseFloat(await mark.evaluate((el) => getComputedStyle(el).fontSize));
  const mt = parseFloat(await mark.evaluate((el) => getComputedStyle(el).marginTop));
  const me = await mark.evaluate((el) => getComputedStyle(el).marginInlineEnd);
  expect(mt, "-0.4em block margin").toBeCloseTo(-0.4 * fontSize, 1);
  expect(me).toBe("8px");
  expect((await mark.boundingBox())!.height, "mark is about 2.1em tall").toBeGreaterThan(43);
});
