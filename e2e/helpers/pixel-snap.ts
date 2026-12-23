import type { Locator } from "@playwright/test";

/**
 * Moves an element onto a whole-pixel position just before an element
 * screenshot.
 *
 * Why: when content above an element changes height by a fraction of a pixel
 * (e.g. other QA data on the page), the element starts at a fractional y.
 * The screenshot clip then rounds differently (366x354 vs 366x355) and the
 * text antialiases differently, so the shot fails on identical content
 * (E2E preview run 51338617629, 23 Dec 2026: ticket-actions, application-closed,
 * unfinished-checkout). Shifting the element by its own fraction with the CSS
 * `translate` property (does not touch layout or the element's own transform)
 * makes every run shoot the same pixels. Call it right before toHaveScreenshot,
 * and measure nothing on the element afterwards.
 *
 * Returns the offset applied, for logging.
 */
export async function snapToWholePixel(el: Locator): Promise<{ dx: number; dy: number }> {
  await el.scrollIntoViewIfNeeded();
  return el.evaluate((node) => {
    const h = node as HTMLElement;
    h.style.translate = "";
    const r = h.getBoundingClientRect();
    // Scroll offsets are whole pixels, so the fraction of the viewport
    // position is the fraction of the page position.
    const dx = -(r.left - Math.floor(r.left));
    const dy = -(r.top - Math.floor(r.top));
    if (dx !== 0 || dy !== 0) h.style.translate = `${dx}px ${dy}px`;
    return { dx, dy };
  });
}
