import { test, expect } from "./helpers/test";
import { FIXTURE_EVENT_ID } from "./helpers/roles";
import { LOGO_BEAM_PATH, LOGO_COLORS, LOGO_HEADS } from "../src/lib/brand-logo";

/**
 * AFA logo (Hitesh, 5 Dec 2026): the "Crowd in the light" mark (an
 * A-shaped spotlight beam with six audience heads) replaces the three bars
 * everywhere the app draws its logo. Unit side: scripts/brand-logo.test.ts.
 * This spec checks what the deployed app serves, at 390 (mobile-chrome)
 * and 1440 (chromium-desktop). Read-only.
 */

const OLD_BAR = /M18 18h28v8H18z|width="28" height="8"/;

test.describe("AFA logo is the Crowd in the light mark", () => {
  test("app icon /icon.svg is the beam with six heads", async ({ page }) => {
    const res = await page.request.get("/icon.svg");
    expect(res.ok(), `GET /icon.svg: HTTP ${res.status()}`).toBeTruthy();
    const svg = await res.text();
    expect(svg).toContain(`d="${LOGO_BEAM_PATH}"`);
    expect(svg.match(/<circle /g)?.length, "six audience heads").toBe(LOGO_HEADS.length);
    expect(svg).not.toMatch(OLD_BAR);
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

  test("share poster logo tile has round heads, not bars", async ({ page }) => {
    const res = await page.request.get(`/api/posters/organiser/${FIXTURE_EVENT_ID}/`);
    expect(res.status(), "organiser share poster for the fixture event").toBe(200);
    const b64 = (await res.body()).toString("base64");
    await page.setContent("<canvas id=c></canvas>");
    // Bounding box of amber (#C9973A) pixels in the poster's top-left logo
    // area: the old middle bar was 24px wide, the new amber head ~4px.
    const box = await page.evaluate(
      async ({ src, amber }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.getElementById("c") as HTMLCanvasElement;
        c.width = 240;
        c.height = 240;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, 240, 240);
        const [r0, g0, b0] = [1, 3, 5].map((i) => parseInt(amber.slice(i, i + 2), 16));
        let minX = 999, maxX = -1;
        for (let y = 0; y < 240; y++)
          for (let x = 0; x < 240; x++) {
            const i = (y * 240 + x) * 4;
            if (Math.abs(data[i] - r0) < 24 && Math.abs(data[i + 1] - g0) < 24 && Math.abs(data[i + 2] - b0) < 24) {
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
            }
          }
        return { found: maxX >= 0, width: maxX - minX + 1 };
      },
      { src: `data:image/png;base64,${b64}`, amber: LOGO_COLORS.headAccent },
    );
    expect(box.found, "the amber middle head is drawn in the logo tile").toBe(true);
    expect(box.width, "amber shape is a small head, not the old 24px bar").toBeLessThan(12);
  });
});
