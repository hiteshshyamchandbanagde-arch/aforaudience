import { test, expect } from "./helpers/test";
import { ADMIN_AUTH_FILE } from "./helpers/temp-admin";

/**
 * BUG-2609-076 part 3 - Admin > Artists cards: the stat row was a wrapping
 * flex row, so "FEATURED PROGRESS" fell to a second line on some cards and
 * the stats of different cards did not line up. It is now a fixed grid
 * (2 columns on a phone, 5 from lg) and labels never wrap. Read-only.
 * Runs in both projects (1440 desktop, 390 phone).
 */
test.use({ storageState: ADMIN_AUTH_FILE });

test("[BUG-2609-076] admin artist cards: stats on one aligned grid, labels on one line", async ({ page, isMobile }) => {
  await page.goto("/dashboard/admin/artists");
  const cards = page.locator("[data-afa-artist-card]");
  await expect(cards.first()).toBeVisible({ timeout: 20_000 });

  const count = Math.min(await cards.count(), 3);
  const columnLefts: number[][] = [];
  for (let i = 0; i < count; i++) {
    const stats = cards.nth(i).locator("[data-afa-artist-stats] [data-afa-stat]");
    await expect(stats).toHaveCount(5);
    const boxes = await stats.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y })));
    const tops = boxes.map((b) => Math.round(b.y));
    if (isMobile) {
      // Two per row: stats 0/1 and 2/3 share a row.
      expect(Math.abs(tops[0] - tops[1])).toBeLessThanOrEqual(1);
      expect(Math.abs(tops[2] - tops[3])).toBeLessThanOrEqual(1);
    } else {
      // One row: all five stats start at the same height.
      for (const t of tops) expect(Math.abs(t - tops[0])).toBeLessThanOrEqual(1);
    }
    columnLefts.push(boxes.map((b) => Math.round(b.x)));

    // Every label is a single line and fits its cell.
    const labels = await cards.nth(i).locator("[data-afa-stat-label]").evaluateAll((els) =>
      els.map((el) => {
        const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.5;
        const cell = el.parentElement!.getBoundingClientRect();
        return { text: el.textContent, h: el.getBoundingClientRect().height, lh, w: el.scrollWidth, cellW: cell.width };
      })
    );
    for (const l of labels) {
      expect(l.h, `${l.text} is on one line`).toBeLessThan(l.lh * 1.5);
      expect(l.w, `${l.text} fits its cell`).toBeLessThanOrEqual(Math.ceil(l.cellW) + 1);
    }
  }

  // Same columns on every card (a fixed grid, not content-sized).
  for (const lefts of columnLefts.slice(1)) {
    lefts.forEach((x, j) => expect(Math.abs(x - columnLefts[0][j])).toBeLessThanOrEqual(1));
  }
});
