import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";
import { PAE_SEATS_EVENT_ID } from "./helpers/pay-at-entry-fixture";

/**
 * Batch 4 A2 item 6 (25 Dec 2026) - numbered-seat page heading on a phone:
 * "Choose your seats", "Spots Available" and "98 left" stood side by side
 * and each broke over two lines. Below 600px the title has its own line and
 * "Spots Available · 98 left" sits under it on ONE line. Checked at 390 in
 * English and the two longest dictionary texts (Spanish, Telugu); at 1440
 * the row stays side by side. Signed out, read-only, on the numbered-seat
 * pay-at-entry fixture (helpers/pay-at-entry-fixture.ts).
 */

async function measure(page: Page) {
  const heading = page.locator("[data-afa-seat-heading]");
  await expect(heading).toBeVisible({ timeout: 20_000 });
  return heading.evaluate((el) => {
    const title = el.querySelector("[data-afa-seat-title]") as HTMLElement;
    const state = el.querySelector("[data-afa-seat-state]") as HTMLElement;
    const t = title.getBoundingClientRect();
    const s = state.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(state).lineHeight) || parseFloat(getComputedStyle(state).fontSize) * 1.5;
    return { tTop: t.top, tBottom: t.bottom, sTop: s.top, sRight: s.right, sHeight: s.height, lh, vw: window.innerWidth, stateText: state.innerText };
  });
}

for (const locale of ["en", "es", "te"]) {
  test(`[B4-A2] seat page heading: own line for the title, one line for the seats left (${locale})`, async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await page.addInitScript((l) => localStorage.setItem("afa-locale", l), locale);
    await page.goto(`/events/${PAE_SEATS_EVENT_ID}/seats/`);
    const m = await measure(page);
    expect(m.stateText).toMatch(/·/);
    if (isMobile) {
      expect(m.sTop, "the seats line is under the title").toBeGreaterThanOrEqual(m.tBottom - 1);
      expect(m.sHeight, "the seats line is one line").toBeLessThan(m.lh * 1.6);
      expect(m.sRight, "and fits the screen").toBeLessThanOrEqual(m.vw);
    } else {
      expect(m.sTop, "side by side on desktop").toBeLessThan(m.tBottom);
    }
  });
}
