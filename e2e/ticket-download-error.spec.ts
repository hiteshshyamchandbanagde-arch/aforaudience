import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-028 - a failed ticket PDF download lands on a friendly page
 * (title, Retry, My Tickets), never the raw {"error":"Failed to generate
 * ticket"} JSON. The route redirects browsers to /tickets/ticket-error/
 * (unit: scripts/ticket-download-error.test.ts); this checks the page at
 * 390 and 1440. Reads only; writes no data.
 *
 * Regression shape: /tickets/ticket-error/ does not exist on origin/qa.
 */
test.use({ storageState: authFile("atul") });

test("[BUG-2612-028] ticket download error page: Retry + My Tickets, no raw JSON", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await page.goto("/tickets/ticket-error/?booking=cmxwvxpht000002mminn14ny6");
  const main = page.locator("[data-afa-ticket-error]");
  await expect(main.getByRole("heading", { name: "We couldn't make your ticket PDF" })).toBeVisible();
  await expect(main.locator("[data-afa-ticket-retry]")).toHaveAttribute("href", "/api/bookings/cmxwvxpht000002mminn14ny6/ticket");
  await expect(main.locator("[data-afa-ticket-error-my-tickets]")).toHaveAttribute("href", /\/tickets\/?$/);
  await expect(page.getByText("Failed to generate ticket")).toHaveCount(0);
  await page.screenshot({ path: `test-results/bug-2612-028-ticket-error-${vp}.png`, fullPage: false });
});

test("[BUG-2612-028] a bad booking id never renders a Retry link", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto("/tickets/ticket-error/?booking=%22%3E%3Cscript%3E");
  await expect(page.locator("[data-afa-ticket-retry]")).toHaveCount(0);
  await expect(page.locator("[data-afa-ticket-error-my-tickets]")).toBeVisible();
});
