import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { serverFlags } from "./helpers/flags";
import type { Page } from "@playwright/test";

/**
 * GEN-2612-022 (22 Dec 2026) - audience "Pay by UPI (you confirm)" is behind
 * the server flag AUDIENCE_UPI (FLAG_AUDIENCE_UPI, default OFF). The flag
 * can't be set ON for a CI preview, so the server side is covered by
 * scripts/audience-upi.test.ts; this spec checks:
 *   - the target's real flag (helpers/flags.ts; previews OFF, QA ON since
 *     22 Dec): OFF = no UPI option in the Create Event picker and the UPI
 *     action API is the flag 404; ON = the option is listed and the API
 *     runs (unknown booking -> "Booking not found").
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

// The target's real flag decides which state is asserted (previews: OFF; QA
// since 22 Dec: ON). Each branch is a real assertion; never a skip.
test("[H3] real flag: /api/flags audienceUpi matches the UPI action API (404 Not found when OFF; reaches the booking lookup when ON)", async ({ request }) => {
  const { audienceUpi } = await serverFlags(request);
  const res = await request.post("/api/bookings/not-a-booking/upi/", { data: { action: "markPaid", utr: "123456789012" } });
  expect(res.status()).toBe(404);
  // OFF: the flag gate answers before anything else. ON: the route runs and
  // the made-up booking id is not found.
  expect((await res.json()).error).toBe(audienceUpi ? "Booking not found" : "Not found");
});

test("[H3] real flag: Create Event picker shows Pay by UPI only when the flag is ON", async ({ page, request, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  const { audienceUpi } = await serverFlags(request);
  await useRuleViewport(page, isMobile);
  await gotoDashboard(page, "/dashboard/organiser/events/create");
  const picker = page.getByTestId("payment-mode-picker");
  await expect(picker).toBeVisible();
  await expect(picker.locator('input[value="PAY_AT_ENTRY"]')).toBeVisible();
  if (!audienceUpi) {
    await expect(picker.locator('input[value="UPI_DIRECT"]')).toHaveCount(0);
    await expect(picker.getByText("Pay by UPI (you confirm)")).toHaveCount(0);
    await expect(picker.getByTestId("payment-mode-upi-needs-id")).toHaveCount(0);
  } else {
    // ON: the option is listed. Enabled or "Add UPI ID" depends on Omkar's
    // saved UPI ID on QA, which this spec never changes; both client states
    // are covered with mocks below.
    await expect(picker.locator('input[value="UPI_DIRECT"]')).toHaveCount(1);
    await expect(picker.getByText("Pay by UPI (you confirm)")).toBeVisible();
  }
  await picker.scrollIntoViewIfNeeded();
  await picker.screenshot({ path: `test-results/h3-upi-picker-real-${audienceUpi ? "on" : "off"}-${vp}.png` });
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
