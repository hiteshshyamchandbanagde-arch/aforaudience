import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "./helpers/test";

/**
 * New-logo icon set, DEFAULT since 13 Dec 2026 (Hitesh): the standard icon
 * URLs (favicons, apple-touch, PWA 192/512 + maskable) serve the small-mark
 * art from public/brand/newmark/, with no flag and no runtime link swap.
 * ?newlogo=0 (old-logo fallback) changes header/intro/loader only: the icon
 * links and files stay the same. Runs at 390 (mobile-chrome) and 1440
 * (chromium-desktop). Read-only. Unit side: scripts/newlogo-icons.test.ts.
 * No screenshot baseline.
 */

const ICON_LINKS = 'link[rel~="icon"], link[rel="apple-touch-icon"]';
const NEWMARK = join(__dirname, "..", "public", "brand", "newmark");

// Standard URL -> the newmark file it must serve byte for byte.
const DEFAULT_ICONS: Record<string, string> = {
  "/favicon-16x16.png": "favicon-16.png",
  "/favicon-32x32.png": "favicon-32.png",
  "/apple-touch-icon.png": "apple-touch-icon.png",
  "/icon-192x192.png": "icon-192.png",
  "/icon-512x512.png": "icon-512.png",
  "/icon-maskable-192.png": "icon-maskable-192.png",
  "/icon-maskable-512.png": "icon-maskable-512.png",
  "/favicon.ico": "favicon.ico",
};

async function iconPaths(page: import("@playwright/test").Page): Promise<string[]> {
  const hrefs = await page.locator(ICON_LINKS).evaluateAll((els) => els.map((e) => e.getAttribute("href") ?? ""));
  return hrefs.map((h) => new URL(h, page.url()).pathname);
}

test.describe("new-logo icon set (default)", () => {
  test("no flag: every standard icon URL serves the newmark art", async ({ page }) => {
    for (const [url, file] of Object.entries(DEFAULT_ICONS)) {
      const res = await page.request.get(url);
      expect(res.status(), url).toBe(200);
      expect(res.headers()["content-type"] ?? "", `${url} content-type`).toMatch(/^image\/(png|x-icon|vnd\.microsoft\.icon)/);
      expect(Buffer.compare(await res.body(), readFileSync(join(NEWMARK, file))), `${url} is newmark/${file}`).toBe(0);
    }
  });

  test("no flag: icon links are the standard paths (no swap to /brand/, no /icon.svg)", async ({ page }) => {
    await page.goto("/events");
    await page.waitForLoadState("load");
    const paths = await iconPaths(page);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) {
      expect(p, p).not.toMatch(/^\/brand\//);
      expect(p, p).not.toBe("/icon.svg");
    }
    expect(paths).toContain("/favicon-32x32.png");
    expect(paths).toContain("/apple-touch-icon.png");
  });

  test("?newlogo=0 (fallback): icon links stay the same standard paths", async ({ page }) => {
    await page.goto("/events");
    await page.waitForLoadState("load");
    const def = await iconPaths(page);
    await page.goto("/events?newlogo=0");
    await page.waitForLoadState("load");
    expect(await iconPaths(page)).toEqual(def);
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
});
