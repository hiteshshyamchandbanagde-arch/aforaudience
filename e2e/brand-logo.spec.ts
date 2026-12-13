import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "./helpers/test";
import { FIXTURE_EVENT_ID } from "./helpers/roles";
import { LOGO_BEAM_PATH, LOGO_COLORS, LOGO_HEADS } from "../src/lib/brand-logo";

/**
 * AFA logo (Hitesh, 5 Dec 2026): Gemini's "Spotlight & Crowd" mark (an
 * A-shaped spotlight cone with the crowd below) replaces the three bars
 * everywhere the app draws its logo. Unit side: scripts/brand-logo.test.ts.
 * This spec checks what the deployed app serves, at 390 (mobile-chrome)
 * and 1440 (chromium-desktop). Read-only.
 *
 * 13 Dec 2026: the arch-A new logo is the default, so the browser-tab icon
 * is the newmark favicon.ico and the old-mark /icon.svg is gone. The old
 * splash, offline page and posters below still carry Spotlight & Crowd.
 */

const OLD_BAR = /M18 18h28v8H18z|width="28" height="8"/;

test.describe("AFA logo is the Spotlight & Crowd mark", () => {
  test("browser-tab icon is the new-logo favicon.ico; old /icon.svg is gone", async ({ page }) => {
    const svg = await page.request.get("/icon.svg");
    expect(svg.status(), "GET /icon.svg").toBe(404);
    const res = await page.request.get("/favicon.ico");
    expect(res.status(), "GET /favicon.ico").toBe(200);
    const want = readFileSync(join(__dirname, "..", "public", "brand", "newmark", "favicon.ico"));
    expect(Buffer.compare(await res.body(), want), "/favicon.ico is the newmark favicon.ico").toBe(0);
  });

  test("intro splash and loader markup carry the new mark", async ({ page }) => {
    await page.goto("/");
    const splashSvg = page.locator("#intro-splash svg");
    await expect(splashSvg.locator("path")).toHaveAttribute("d", LOGO_BEAM_PATH);
    await expect(splashSvg.locator("circle")).toHaveCount(LOGO_HEADS.length);
    await expect(splashSvg.locator("rect")).toHaveCount(0);
  });

  test("offline page shows the new mark", async ({ page }) => {
    await page.goto("/offline.html");
    const mark = page.locator(".mark svg");
    await expect(mark).toBeVisible();
    await expect(mark.locator("path")).toHaveAttribute("d", LOGO_BEAM_PATH);
    await expect(mark.locator("circle")).toHaveCount(LOGO_HEADS.length);
  });

  test("share poster logo tile is the cone, not flat bars", async ({ page }) => {
    const res = await page.request.get(`/api/posters/organiser/${FIXTURE_EVENT_ID}/`);
    expect(res.status(), "organiser share poster for the fixture event").toBe(200);
    const b64 = (await res.body()).toString("base64");
    await page.setContent("<canvas id=c></canvas>");
    // Bounding box of orange (#C8441A) pixels in the poster's top-left logo
    // area: the old top bar was flat (32 x 8 px); the cone is about as tall
    // as it is wide.
    const box = await page.evaluate(
      async ({ src, orange }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.getElementById("c") as HTMLCanvasElement;
        c.width = 240;
        c.height = 240;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, 240, 240);
        const [r0, g0, b0] = [1, 3, 5].map((i) => parseInt(orange.slice(i, i + 2), 16));
        let minX = 999, maxX = -1, minY = 999, maxY = -1;
        for (let y = 0; y < 240; y++)
          for (let x = 0; x < 240; x++) {
            const i = (y * 240 + x) * 4;
            if (Math.abs(data[i] - r0) < 24 && Math.abs(data[i + 1] - g0) < 24 && Math.abs(data[i + 2] - b0) < 24) {
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minY = Math.min(minY, y);
              maxY = Math.max(maxY, y);
            }
          }
        return { found: maxX >= 0, width: maxX - minX + 1, height: maxY - minY + 1 };
      },
      { src: `data:image/png;base64,${b64}`, orange: LOGO_COLORS.beam },
    );
    expect(box.found, "the orange cone is drawn in the logo tile").toBe(true);
    expect(box.height / box.width, "orange shape is the tall cone, not the old flat bar").toBeGreaterThan(0.7);
  });
});
