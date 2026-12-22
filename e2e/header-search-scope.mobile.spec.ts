import { test, expect } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-034 - the header search follows the page; everywhere other than
 * /venues and /artists it still searches events (unchanged). Phone top bar
 * only (the desktop header box elsewhere is unchanged). Logged out, read-only.
 */
test("[BUG-2612-034] phone header search off /venues still goes to events", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto("/wall-of-fame/");
  const header = page.locator("header[data-afa-top-bar] input[type=search]");
  await expect(header).toBeVisible();
  await expect(header).not.toHaveAttribute("placeholder", "Search venues");
  await header.fill("jazz");
  await header.press("Enter");
  await expect(page).toHaveURL(/\/events\/?\?search=jazz/);
});
