import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { ADMIN_AUTH_FILE } from "./helpers/temp-admin";
import { HRITHIK_UPCOMING_EVENT_ID } from "./helpers/upcoming-fixtures";
import { expectIsolatedShot } from "./helpers/isolated-shot";

/**
 * Batch 3 (24 Dec 2026), the installed iOS app (Home Screen).
 *
 * Item 4 - the installed app could be pinched like a web page. In
 * display-mode standalone only, html/body get touch-action: pan-x pan-y and
 * text inputs at least 16 px; a normal browser tab keeps zoom. No page is
 * wider than the screen at 390 and 430.
 *
 * Item 7 - iOS has no system back button. The mobile top bar shows one back
 * arrow only in the installed app, on iOS, on a page that is not a tab-bar
 * root. Tap: back in the app's own history, or the section's root when the
 * page was opened directly.
 *
 * "Installed" is simulated: navigator.standalone is set before any script
 * runs (the arrow's check), and, since Chromium cannot emulate
 * display-mode, standaloneCss() copies the page's own
 * "@media (display-mode: standalone)" rules into an unconditioned style
 * tag, so the browser applies exactly the rules the installed app gets. The
 * real iPhone check is on the handoff's Human check list. Mobile-only file
 * (*.mobile.spec.ts): this is a phone feature.
 */

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const EVENT = `/events/${HRITHIK_UPCOMING_EVENT_ID}`;
const arrow = (page: Page) => page.locator("[data-afa-top-bar] [data-afa-ios-back]");

async function installed(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true });
  });
}

/** Applies the page's display-mode: standalone rules as if installed; returns how many it found. */
async function standaloneCss(page: Page): Promise<number> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const r of Array.from(rules)) {
        if (!(r instanceof CSSMediaRule) || !/display-mode:\s*standalone/.test(r.media.mediaText)) continue;
        const rest = r.media.mediaText.replace(/\(display-mode:\s*standalone\)\s*(and\s*)?/, "").trim();
        const inner = Array.from(r.cssRules).map((c) => c.cssText).join("\n");
        out.push(rest ? `@media ${rest} {\n${inner}\n}` : inner);
      }
    }
    const style = document.createElement("style");
    style.setAttribute("data-test-standalone", "");
    style.textContent = out.join("\n");
    document.head.appendChild(style);
    return out.length;
  });
}

async function noSideways(page: Page, label: string) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `${label}: page wider than the screen`).toBeLessThanOrEqual(inner);
}

test.describe("item 4: no page pinch in the installed app only", () => {
  test.use({ userAgent: IPHONE_UA });

  test("standalone: pan-x pan-y on html and body, inputs 16 px; a browser tab keeps zoom", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/events");
    const search = page.locator('[data-afa-top-bar] input[type="search"]');
    await expect(search).toBeVisible();
    const tab = await page.evaluate(() => [getComputedStyle(document.documentElement).touchAction, getComputedStyle(document.body).touchAction]);
    expect(tab).toEqual(["auto", "auto"]); // browser tab: zoom kept
    expect(await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeLessThan(16); // browser tab: unchanged

    expect(await standaloneCss(page)).toBeGreaterThanOrEqual(2);
    const app = await page.evaluate(() => [getComputedStyle(document.documentElement).touchAction, getComputedStyle(document.body).touchAction]);
    expect(app).toEqual(["pan-x pan-y", "pan-x pan-y"]);
    expect(await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  });

  for (const width of [390, 430]) {
    test(`standalone at ${width}: home and event page no wider than the screen`, async ({ page }) => {
      await installed(page);
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["/", EVENT]) {
        await page.goto(path, { waitUntil: "domcontentloaded" });
        await expect(page.locator("[data-afa-top-bar]")).toBeVisible();
        await standaloneCss(page);
        await noSideways(page, `${path} at ${width}`);
      }
    });
  }
});

test.describe("item 4: signed-in pages no wider than the screen", () => {
  test.use({ userAgent: IPHONE_UA });

  test.describe("My Tickets", () => {
    test.use({ storageState: authFile("atul") });
    for (const width of [390, 430]) {
      test(`/tickets at ${width}`, async ({ page }) => {
        await installed(page);
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/tickets");
        await expect(page.locator("[data-afa-top-bar]")).toBeVisible();
        await standaloneCss(page);
        await noSideways(page, `/tickets at ${width}`);
      });
    }
  });

  test.describe("Command Center", () => {
    test.use({ storageState: ADMIN_AUTH_FILE });
    for (const width of [390, 430]) {
      test(`/dashboard/admin at ${width}`, async ({ page }) => {
        await installed(page);
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/dashboard/admin");
        await expect(page.locator("[data-afa-tab-bar]").getByRole("link", { name: "Overview" })).toBeVisible();
        await standaloneCss(page);
        await noSideways(page, `/dashboard/admin at ${width}`);
      });
    }
  });
});

test.describe("item 7: back arrow in the installed iOS app", () => {
  test.use({ userAgent: IPHONE_UA });

  test("event page opened from the list: arrow shown, 44x44, goes back to the list", async ({ page }) => {
    await installed(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/events");
    await expect(page.locator("[data-afa-top-bar]")).toBeVisible();
    await expect(arrow(page)).toHaveCount(0); // a tab-bar root page
    await page.goto(EVENT, { waitUntil: "domcontentloaded" });
    await expect(arrow(page)).toBeVisible();
    await expect(arrow(page)).toHaveAttribute("aria-label", "Go back");
    const box = await arrow(page).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await standaloneCss(page);
    await noSideways(page, "event page with the arrow at 390");
    await expectIsolatedShot(arrow(page), "ios-back-arrow-390.png");
    await arrow(page).click();
    await expect(page).toHaveURL(/\/events\/?$/);
  });

  test("event page opened directly: the arrow goes to the section root, never out of the app", async ({ page }) => {
    await installed(page);
    await page.setViewportSize({ width: 430, height: 932 });
    await page.goto(EVENT, { waitUntil: "domcontentloaded" });
    await expect(arrow(page)).toBeVisible();
    await standaloneCss(page);
    await noSideways(page, "event page with the arrow at 430");
    await arrow(page).click();
    await expect(page).toHaveURL(/\/events\/?$/);
  });

  test("absent on root pages", async ({ page }) => {
    await installed(page);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/", "/events", "/artists"]) {
      await page.goto(path);
      await expect(page.locator("[data-afa-top-bar]")).toBeVisible();
      await expect(arrow(page), path).toHaveCount(0);
    }
  });

  test("absent in a browser tab", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(EVENT, { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-afa-top-bar]")).toBeVisible();
    await page.waitForTimeout(500); // the arrow decides after mount
    await expect(arrow(page)).toHaveCount(0);
  });
});

// 25 Dec 2026 (item 2) - a root is only a page with its OWN visible bar
// item. Pages under the admin bar's "More" (Feedback = Approvals, Diary...)
// used to count as roots, so they had no arrow and no BackLink: no way back.
// Overview, Bookings, Revenue, Users are visible bar items (no arrow);
// Revenue and Users also have their own BackLink.
test.describe("item 2: pages under More get the arrow (admin)", () => {
  test.use({ userAgent: IPHONE_UA, storageState: ADMIN_AUTH_FILE });

  test("none on Overview, Bookings, Revenue, Users", async ({ page }) => {
    await installed(page);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/dashboard/admin", "/dashboard/admin/bookings", "/dashboard/admin/revenue", "/dashboard/admin/users"]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.locator("[data-afa-top-bar]")).toBeVisible();
      await page.waitForTimeout(500); // the arrow decides after mount
      await expect(arrow(page), path).toHaveCount(0);
    }
  });

  test("Approvals (Feedback) shows the arrow and goes back to the page before", async ({ page }) => {
    await installed(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard/admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-afa-top-bar]")).toBeVisible();
    await page.goto("/dashboard/admin/feedback", { waitUntil: "domcontentloaded" });
    await expect(arrow(page)).toBeVisible();
    await arrow(page).click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/users\/?$/);
  });

  test("Diary (another More page) shows the arrow; opened directly it goes to the admin overview", async ({ page }) => {
    await installed(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard/admin/diary", { waitUntil: "domcontentloaded" });
    await expect(arrow(page)).toBeVisible();
    await arrow(page).click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/?$/);
  });
});

test.describe("item 7: Android installed app unchanged", () => {
  test.use({ userAgent: ANDROID_UA });

  test("no arrow on Android, even installed", async ({ page }) => {
    await installed(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(EVENT, { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-afa-top-bar]")).toBeVisible();
    await page.waitForTimeout(500); // the arrow decides after mount
    await expect(arrow(page)).toHaveCount(0);
  });
});
