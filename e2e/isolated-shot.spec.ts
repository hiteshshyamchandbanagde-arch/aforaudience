import { test, expect } from "./helpers/test";
import { PNG } from "pngjs";
import { isolateForShot } from "./helpers/isolated-shot";

/**
 * FIX-5 (23 Dec 2026): the isolated element shot (helpers/isolated-shot.ts)
 * does not depend on what sits above the element.
 *
 * application-closed at 390 flipped twice between the same two images
 * (run 51347216806, job 158744506619): same content, only text-edge
 * antialiasing, because other QA data above the card moved it by a fraction
 * of a pixel. This spec owns its page (setContent, no QA data, T8): the same
 * card under 0, 1 and 2 rows of a fractional height must shoot byte-identical
 * images, at 1440 and 390 (the two projects). Same check the dispatch ran
 * live on the three real specs with rows injected above their cards.
 */
const page_ = (rows: number) => `<!doctype html>
<html><head><style>
  body { margin: 0; background: #121212; color: #eee; font: 15px/1.5 sans-serif; }
  main { padding: 13.3px 17.7px; }
  .row { height: 23.37px; }
  .card { border: 1px solid #333; border-radius: 12px; padding: 14.5px; background: #1e1e1e; }
  .card h3 { margin: 0; font-size: 17px; }
  .card p { margin: 4.3px 0 0; font-size: 13.5px; color: #aaa; line-height: 1.43; }
</style></head><body><main>
  ${Array.from({ length: rows }, (_, i) => `<div class="row">row ${i + 1}</div>`).join("")}
  <div class="card" data-card><h3>One-Act Play Festival</h3><p>20 Sept 2026 · Aundh Heritage Theatre, Pune · by Omkar Live Presents</p></div>
</main></body></html>`;

test("[FIX-5] isolated shot: the same card under 0, 1 and 2 fractional rows shoots the same bytes", async ({ page }) => {
  const shots: Buffer[] = [];
  const tops: number[] = [];
  for (const rows of [0, 1, 2]) {
    await page.setContent(page_(rows));
    const card = page.locator("[data-card]");
    tops.push((await card.boundingBox())!.y);
    const { shot, remove } = await isolateForShot(card);
    await expect(shot).toHaveCSS("position", "absolute");
    expect(await shot.evaluate((el) => el.getBoundingClientRect().top), "clone at a whole pixel (0)").toBe(0);
    shots.push(await shot.screenshot({ animations: "disabled", caret: "hide", scale: "css" }));
    await remove();
    await expect(page.locator("[data-afa-isolated-shot]"), "layer removed after the shot").toHaveCount(0);
  }
  // The rows really move the card by a fraction of a pixel.
  expect(new Set(tops.map((t) => t % 1)).size, `card tops ${tops.join(", ")}`).toBeGreaterThan(1);
  expect(shots[1].equals(shots[0]), "1 row above: same bytes as 0 rows").toBe(true);
  expect(shots[2].equals(shots[0]), "2 rows above: same bytes as 0 rows").toBe(true);
});

/**
 * door-release at 1440 (25 Dec 2026, short test 51667794060): the same clone
 * came out with LCD (coloured subpixel) text on the first page of a fresh
 * browser and with grayscale text ~3 s later (170 px / 1158 px different).
 * `grayscaleText` puts `will-change: transform` on the layer, where Chromium
 * never draws LCD text: grey text on a grey card must give only grey pixels
 * (R = G = B), whatever state the page is in, at both sizes.
 */
test("[door-release 1440] isolated shot with grayscaleText: grey text gives only grey pixels (no LCD colour fringes)", async ({ page }) => {
  await page.setContent(page_(1));
  const card = page.locator("[data-card]");
  const { shot, remove } = await isolateForShot(card, { grayscaleText: true });
  await expect(page.locator("[data-afa-isolated-shot]")).toHaveCSS("will-change", "transform");
  const png = PNG.sync.read(await shot.screenshot({ animations: "disabled", caret: "hide", scale: "css" }));
  await remove();
  let coloured = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const [r, g, b] = [png.data[i], png.data[i + 1], png.data[i + 2]];
    if (r !== g || g !== b) coloured++;
  }
  expect(coloured, "pixels with colour (LCD text) in a grey-only card").toBe(0);
});
