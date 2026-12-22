import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * GEN-2612-022 (22 Dec 2026) - audience "Pay by UPI (you confirm)" is behind
 * the server flag AUDIENCE_UPI (FLAG_AUDIENCE_UPI, default OFF). The flag
 * can't be set ON for a CI preview, so the server side is covered by
 * scripts/audience-upi.test.ts; this spec checks:
 *   - flag OFF (the real preview): /api/flags says OFF, the Create Event
 *     picker has no UPI option, and the UPI action API is a 404.
 *   - the picker's client states with /api/flags and /api/organisers/me
 *     answered in the browser (page.route; nothing on QA is changed):
 *     flag ON + no UPI ID -> option disabled + "Add UPI ID" link;
 *     flag ON + UPI ID -> selectable, with the no-collect help.
 *
 * Writes no data (nothing is submitted). Persona state is never touched.
 */
test.use({ storageState: authFile("omkar") });

async function injectFlags(page: Page, audienceUpi: boolean, upiId: string | null) {
  await page.route("**/api/flags", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ faq: false, installPrompt: false, audienceUpi }),
    })
  );
  await page.route("**/api/organisers/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ id: "x", orgName: "Test Org", bio: null, upiId, upiQrUrl: null }),
    })
  );
}

test("[H3] flag OFF: /api/flags reports audienceUpi false and the UPI action API is 404", async ({ request }) => {
  const flags = await request.get("/api/flags");
  expect(flags.ok()).toBe(true);
  expect((await flags.json()).audienceUpi).toBe(false);

  const res = await request.post("/api/bookings/not-a-booking/upi", { data: { action: "markPaid", utr: "123456789012" } });
  expect(res.status()).toBe(404);
});

test("[H3] flag OFF: Create Event picker has no Pay by UPI option", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await gotoDashboard(page, "/dashboard/organiser/events/create");
  const picker = page.getByTestId("payment-mode-picker");
  await expect(picker).toBeVisible();
  await expect(picker.locator('input[value="PAY_AT_ENTRY"]')).toBeVisible();
  await expect(picker.locator('input[value="UPI_DIRECT"]')).toHaveCount(0);
  await expect(picker.getByText("Pay by UPI (you confirm)")).toHaveCount(0);
  await expect(picker.getByTestId("payment-mode-upi-needs-id")).toHaveCount(0);
  await picker.scrollIntoViewIfNeeded();
  await picker.screenshot({ path: `test-results/h3-upi-picker-off-${vp}.png` });
});

test("[H3] flag ON (mocked), no UPI ID: option disabled with an Add UPI ID link", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await injectFlags(page, true, null);
  await gotoDashboard(page, "/dashboard/organiser/events/create");
  const picker = page.getByTestId("payment-mode-picker");
  await expect(picker.locator('input[value="UPI_DIRECT"]')).toBeDisabled();
  const needs = picker.getByTestId("payment-mode-upi-needs-id");
  await expect(needs).toContainText("Add your UPI ID to use this.");
  await expect(needs.getByRole("link", { name: "Add UPI ID" })).toHaveAttribute("href", "/dashboard/organiser/edit/");
  await picker.scrollIntoViewIfNeeded();
  await picker.screenshot({ path: `test-results/h3-upi-picker-needs-id-${vp}.png` });
});

test("[H3] flag ON (mocked) + UPI ID: option selectable with the never-holds-money help", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await injectFlags(page, true, "org@okaxis");
  await gotoDashboard(page, "/dashboard/organiser/events/create");
  const picker = page.getByTestId("payment-mode-picker");
  const upi = picker.locator('input[value="UPI_DIRECT"]');
  await expect(upi).toBeEnabled();
  await upi.check();
  await expect(picker.getByTestId("payment-mode-upi-direct-help")).toContainText("AforAudience never holds this money.");
  await expect(picker.getByTestId("payment-mode-upi-needs-id")).toHaveCount(0);
  await picker.scrollIntoViewIfNeeded();
  await picker.screenshot({ path: `test-results/h3-upi-picker-on-${vp}.png` });
});
