import type { Locator } from "@playwright/test";
import { test, expect, gotoDashboard, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import en from "../src/lib/i18n/dictionaries/en";

/**
 * BUG-2612-031 - the GA section rows on the venue form (SeatSectionEditor)
 * at 390 and 1440. On a phone the name / seats / price / Free / ✕ row was
 * squeezed into one line: 1000 seats showed as "10", ₹200 showed blank and
 * the placeholders were cut ("Section r", "Se", "₹ F"). Now every field has
 * a visible label and the typed values fit their boxes.
 *
 * Nothing is saved: the spec types into the create form and leaves (the
 * form's localStorage draft lives only in this test's browser context).
 */

const f = en.venueDashboard.venueForm;

test.use({ storageState: authFile("vinayak") });

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

/** True when the input's whole value is visible (no text cut or scrolled). */
async function valueFits(input: Locator) {
  return input.evaluate((el) => {
    const i = el as HTMLInputElement;
    const cs = getComputedStyle(i);
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const text = ctx.measureText(i.value).width;
    const room = i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return { fits: i.scrollWidth <= i.clientWidth && text <= room, value: i.value, text, room };
  });
}

test("[BUG-2612-031] section row: labels show and 1000 seats / ₹2000 / ₹50,000 fit their boxes", async ({ page, isMobile }) => {
  await gotoDashboard(page, "/dashboard/venue/create/");
  const row = page.locator("[data-afa-section-row]").first();
  await expect(row).toBeVisible();

  // Visible labels, not placeholder-only.
  for (const [field, label] of [["name", f.sectionName], ["seats", f.seats], ["price", f.price]] as const) {
    const lab = row.locator(`[data-afa-field="${field}"] > span`).first();
    await expect(lab).toBeVisible();
    await expect(lab).toHaveText(label);
  }

  await row.locator('[data-afa-field="name"] input').fill("Balcony");
  const seats = row.locator('[data-afa-field="seats"] input');
  const price = row.locator('[data-afa-field="price"] input');

  for (const [input, value] of [[seats, "1000"], [price, "2000"], [seats, "99999"], [price, "50000"]] as const) {
    await input.fill(value);
    await expect(input).toHaveValue(value);
    const r = await valueFits(input);
    expect(r.fits, `"${r.value}" fits its box (text ${r.text}px, room ${r.room}px)`).toBe(true);
  }

  // On a phone the name takes the whole first line; seats and price sit below it.
  const nameBox = (await row.locator('[data-afa-field="name"] input').boundingBox())!;
  const seatsBox = (await seats.boundingBox())!;
  if (isMobile) {
    expect(seatsBox.y, "seats sit below the name on a phone").toBeGreaterThan(nameBox.y + nameBox.height - 1);
  } else {
    expect(Math.abs(seatsBox.y - nameBox.y), "one row at 1440").toBeLessThan(2);
  }

  await hideFloatingOverlays(page);
  await row.screenshot({ path: test.info().outputPath(`section-row-${isMobile ? 390 : 1440}.png`) });
});
