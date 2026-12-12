import { test, expect } from "./helpers/test";

/**
 * New-logo icon set (preview-only, Hitesh 13 Dec 2026): with ?newlogo=1
 * every browser-icon link (<link rel~="icon">, apple-touch-icon) points at
 * the small-mark files in public/brand/newmark/ (layout inline script +
 * NewLogoProvider), and each of those URLs serves an image. ?newlogo=0
 * leaves the current icons alone. Runs at 390 (mobile-chrome) and 1440
 * (chromium-desktop). Read-only; the cookie lives in the test context.
 * Unit side: scripts/newlogo-icons.test.ts. No screenshot baseline.
 */

const ICON_LINKS = 'link[rel~="icon"], link[rel="apple-touch-icon"]';

async function iconHrefs(page: import("@playwright/test").Page): Promise<string[]> {
  return page.locator(ICON_LINKS).evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
}

test.describe("new-logo icon set", () => {
  test("?newlogo=1: every icon link points under /brand/newmark/ and serves an image", async ({ page }) => {
    await page.goto("/events?newlogo=1");
    await expect
      .poll(async () => {
        const hrefs = await iconHrefs(page);
        return hrefs.length > 0 && hrefs.every((h) => new URL(h, page.url()).pathname.startsWith("/brand/newmark/"));
      }, { message: "all icon hrefs under /brand/newmark/" })
      .toBe(true);
    await expect(page.locator('link[rel="apple-touch-icon"]').first()).toHaveAttribute("href", "/brand/newmark/apple-touch-icon.png");
    await expect(page.locator('link[rel~="icon"]').first()).toBeAttached();

    const hrefs = [...new Set(await iconHrefs(page))];
    for (const href of hrefs) {
      const res = await page.request.get(href);
      expect(res.status(), href).toBe(200);
      const type = res.headers()["content-type"] ?? "";
      expect(type, `${href} content-type`).toMatch(/^image\/(png|x-icon|vnd\.microsoft\.icon)/);
    }
  });

  test("every generated newmark file is served", async ({ page }) => {
    for (const name of [
      "favicon-16.png", "favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png",
      "icon-maskable-192.png", "icon-maskable-512.png", "splash-mark-512.png",
    ]) {
      const res = await page.request.get(`/brand/newmark/${name}`);
      expect(res.status(), name).toBe(200);
      expect(res.headers()["content-type"], name).toContain("image/png");
    }
    const ico = await page.request.get("/brand/newmark/favicon.ico");
    expect(ico.status()).toBe(200);
    expect(ico.headers()["content-type"]).toMatch(/^image\/(x-icon|vnd\.microsoft\.icon)/);
  });

  test("?newlogo=0: icon links are the current ones, none under /brand/", async ({ page }) => {
    await page.goto("/events?newlogo=0");
    await page.waitForLoadState("load");
    const hrefs = await iconHrefs(page);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(new URL(h, page.url()).pathname, h).not.toMatch(/^\/brand\//);
    const paths = hrefs.map((h) => new URL(h, page.url()).pathname);
    expect(paths).toContain("/favicon-32x32.png");
    expect(paths).toContain("/apple-touch-icon.png");
  });
});
