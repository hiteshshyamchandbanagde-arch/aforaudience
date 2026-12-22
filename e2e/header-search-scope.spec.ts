import { test, expect } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-034 - on /venues the header search typed "Delhi" jumped to Events
 * ("No events matching 'Delhi'"). The header search now follows the page:
 * on /venues it searches venues, and the page's own box and the header box
 * share one query (?q=).
 *
 * 390: the phone top bar reads "Search venues"; typing Delhi + Enter stays
 * on /venues, the page's own box shows Delhi, the URL carries q=Delhi.
 * 1440: the desktop header search reads "Search venues"; Delhi + Enter stays
 * on /venues and fills the page's own box. Logged out, read-only, no data
 * dependence (asserts where the search goes, not which venues match).
 */

test("[BUG-2612-034] header search on /venues searches venues, not events", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto("/venues/");

  const header = isMobile
    ? page.locator("header[data-afa-top-bar] input[type=search]")
    : page.locator("input.afa-search-input").first();
  // Desktop page-variant nav may keep the search behind its icon.
  if (!isMobile && !(await header.isVisible())) {
    await page.getByRole("button", { name: /search/i }).first().click();
  }
  await expect(header).toBeVisible();
  await expect(header).toHaveAttribute("placeholder", "Search venues");

  await header.fill("Delhi");
  await header.press("Enter");

  await expect(page).toHaveURL(/\/venues\/?\?q=Delhi/);
  await expect(page.getByText(/No events matching/i)).toHaveCount(0);
  // The page's own box shares the query.
  await expect(page.getByPlaceholder("Search by name or city")).toHaveValue("Delhi");
});

