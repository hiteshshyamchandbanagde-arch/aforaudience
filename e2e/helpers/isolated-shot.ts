import { expect, type Locator, type PageAssertionsToHaveScreenshotOptions } from "@playwright/test";

/**
 * Element screenshot that does not depend on anything else on the page
 * (FIX-5, 23 Dec 2026).
 *
 * Why: an element's text antialiasing depends on where it sits on the page.
 * Other QA data above it (e.g. an extra application for Hrithik) moves it by
 * a fraction of a pixel, and the same card shot two different images
 * (application-closed at 390: 474 px different in run 51347216806 and again
 * in job 158744506619, identical content). Translating the element onto a
 * whole pixel (the old snapToWholePixel) was not enough.
 *
 * What it does: deep-clones the element (its computed width, inherited text
 * styles and custom properties copied from its parent, same document so the
 * same theme and fonts) into a fixed, opaque layer at top/left 0, on the
 * background that is really behind the element, with no transform or
 * translate, shoots the clone, then removes the layer. Every non-visual
 * assertion stays on the real element; the clone is only shot.
 *
 * `mask` gets the clone, so masks are taken inside it.
 *
 * `grayscaleText` (door-release at 1440, 25 Dec 2026): at a whole-number
 * device scale (desktop, 1x) Chromium may draw the clone's text with LCD
 * (coloured subpixel) antialiasing or with grayscale antialiasing, and which
 * one depends on the page's state, not on the content: on the first page of
 * a fresh browser the clone came out LCD for about 3 s, then grayscale (same
 * clone, nothing in the DOM or styles changed; 170 px / 1158 px different in
 * short test 51667794060). `will-change: transform` on the layer gives the
 * layer its own compositing layer where Chromium never uses LCD text, so the
 * picture is the same cold or warm. Opt-in, so baselines made without it
 * stay as they are. Phones (fractional scale) never get LCD text and their
 * pictures are already stable, but the layer still changes their pixels:
 * pass it only at desktop size (door-release.spec.ts: `!isMobile`).
 */
export type IsolatedShotOptions = Omit<PageAssertionsToHaveScreenshotOptions, "mask"> & {
  mask?: (shot: Locator) => Locator[];
  grayscaleText?: boolean;
};

/** Extra rows above the element, only for the 0/1/2-row proof (FIX-5). */
const PROOF_ROWS = Number(process.env.AFA_SHOT_PROOF_ROWS ?? 0);

export async function expectIsolatedShot(el: Locator, name: string, options: IsolatedShotOptions = {}): Promise<void> {
  const { mask, grayscaleText, ...rest } = options;
  if (PROOF_ROWS > 0) await addProofRows(el, PROOF_ROWS);
  const { shot, remove } = await isolateForShot(el, { grayscaleText });
  try {
    if (process.env.AFA_SHOT_PROOF_DIR) {
      const dir = process.env.AFA_SHOT_PROOF_DIR;
      await shot.screenshot({ path: `${dir}/${name.replace(/\.png$/, "")}-rows${PROOF_ROWS}.png`, animations: "disabled", scale: "css", caret: "hide", mask: mask?.(shot) });
    }
    await expect(shot).toHaveScreenshot(name, { ...rest, ...(mask ? { mask: mask(shot) } : {}) });
  } finally {
    await remove();
  }
}

/**
 * Puts the deep clone of `el` alone in the top layer. Returns the clone (to
 * shoot) and `remove` (takes the layer away). expectIsolatedShot uses it;
 * isolated-shot.spec.ts tests it.
 */
export async function isolateForShot(el: Locator, opts: { grayscaleText?: boolean } = {}): Promise<{ shot: Locator; remove: () => Promise<void> }> {
  await el.evaluate(async (node, grayscaleText) => {
    const src = node as HTMLElement;
    document.querySelector("[data-afa-isolated-shot]")?.remove();
    const rect = src.getBoundingClientRect();

    // The colour really behind the element: its nearest opaque ancestor.
    const clear = (c: string) => c === "transparent" || /rgba\(.*,\s*0\)$/.test(c);
    let background = "";
    for (let p = src.parentElement; p && !background; p = p.parentElement) {
      const c = getComputedStyle(p).backgroundColor;
      if (!clear(c)) background = c;
    }
    background ||= "rgb(255, 255, 255)";

    const layer = document.createElement("div");
    layer.setAttribute("data-afa-isolated-shot", "");
    // Inherited text styles and custom properties the element gets from its ancestors.
    const parent = src.parentElement ? getComputedStyle(src.parentElement) : null;
    if (parent) {
      const inherited = [
        "color", "font-family", "font-size", "font-weight", "font-style", "font-stretch",
        "font-feature-settings", "font-variation-settings", "font-kerning",
        "letter-spacing", "word-spacing", "text-align", "text-transform", "text-rendering",
        "-webkit-font-smoothing", "white-space", "direction", "writing-mode", "color-scheme",
      ];
      for (const p of inherited) layer.style.setProperty(p, parent.getPropertyValue(p));
      // line-height: getComputedStyle gives px, but a unitless line-height
      // inherits as a ratio (children with their own font-size scale it).
      // Pass the ratio on, not the px (a px copy made every line too tall).
      const lh = parseFloat(parent.lineHeight);
      const fs = parseFloat(parent.fontSize);
      layer.style.lineHeight = Number.isFinite(lh) && fs > 0 ? String(lh / fs) : "normal";
      for (let i = 0; i < parent.length; i++) {
        const p = parent[i];
        if (p.startsWith("--")) layer.style.setProperty(p, parent.getPropertyValue(p));
      }
    }
    Object.assign(layer.style, {
      position: "fixed",
      top: "0px",
      left: "0px",
      right: "0px",
      bottom: "0px",
      margin: "0",
      padding: "0",
      border: "0",
      transform: "none",
      translate: "none",
      zIndex: "2147483647",
      background,
      overflow: "hidden",
    });
    if (grayscaleText) layer.style.willChange = "transform";

    const clone = src.cloneNode(true) as HTMLElement;
    Object.assign(clone.style, {
      position: "absolute",
      top: "0px",
      left: "0px",
      margin: "0",
      boxSizing: "border-box",
      width: `${rect.width}px`,
      transform: "none",
      translate: "none",
    });
    layer.appendChild(clone);
    document.body.appendChild(layer);
    // Cloned images come from the cache; wait until they are decoded.
    await Promise.all(Array.from(clone.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
    if (clone.getBoundingClientRect().height > window.innerHeight) {
      throw new Error(`isolateForShot: element is taller than the viewport (${clone.getBoundingClientRect().height}px)`);
    }
  }, opts.grayscaleText ?? false);
  const layer = el.page().locator("[data-afa-isolated-shot]");
  return {
    shot: layer.locator(":scope > *"),
    remove: async () => {
      await layer.evaluate((n) => n.remove()).catch(() => undefined);
    },
  };
}

/** Adds `n` rows of a fractional height right above the element (proof only). */
async function addProofRows(el: Locator, n: number) {
  await el.evaluate((node, count) => {
    for (let i = 0; i < count; i++) {
      const row = document.createElement("div");
      row.setAttribute("data-afa-proof-row", "");
      row.style.height = "23.37px";
      row.textContent = `proof row ${i + 1}`;
      node.parentElement?.insertBefore(row, node);
    }
  }, n);
}
