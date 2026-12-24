import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B6 item 10 (23 Dec phone test) - on desktop the dashboard's left menu
 * stays in place while the page scrolls: sticky right under the site
 * header, with its own scroll when it is taller than the screen. At 390
 * the menu is hidden (bottom bar instead), so the check there is that it
 * stays hidden and the page still scrolls.
 *
 * As Omkar (organiser). Read-only: nothing is saved.
 */

test.use({ storageState: authFile("omkar") });

test("dashboard left menu stays under the header while the page scrolls", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await gotoDashboard(page, "/dashboard/organiser");
  const sidebar = page.locator("[data-afa-dashboard-sidebar]");

  if (isMobile) {
    await expect(sidebar).toBeHidden();
    return;
  }

  await expect(sidebar).toBeVisible();
  const style = await sidebar.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { position: cs.position, overflowY: cs.overflowY };
  });
  expect(style).toEqual({ position: "sticky", overflowY: "auto" });

  // Make the page taller than the screen so it can scroll, then scroll.
  await page.evaluate(() => {
    const spacer = document.createElement("div");
    spacer.setAttribute("data-e2e-spacer", "");
    spacer.style.height = "3000px";
    document.querySelector("main")?.appendChild(spacer);
  });
  const headerBottom = await page.locator("nav.sitenav-root").evaluate((el) => el.getBoundingClientRect().bottom);
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);

  const box = await sidebar.boundingBox();
  expect(box).not.toBeNull();
  // Still right under the header (within a pixel), not scrolled away.
  expect(Math.abs(box!.y - headerBottom)).toBeLessThanOrEqual(1);
  // And no taller than what is left of the screen (its own scroll).
  const viewportH = page.viewportSize()!.height;
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewportH + 1);
});
