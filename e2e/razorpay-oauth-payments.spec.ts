import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { serverFlags } from "./helpers/flags";
import type { Page } from "@playwright/test";

/**
 * R2 / GEN-2612-014 part 2 (22 Dec 2026) - ticket payments into the
 * organiser's connected Razorpay account + the AforAudience buyer fee, behind
 * FLAG_RAZORPAY_CONNECT (OFF on previews). Order / signature / capture /
 * refund / webhook logic is covered by scripts/razorpay-oauth-payments.test.ts
 * (injected fetcher; no Razorpay call from CI). This spec:
 *   - the target's real flag (helpers/flags.ts): OFF = partner webhook 404,
 *     ON = it rejects a bad signature (400);
 *   - flag OFF (status mocked { enabled: false }) + paid switch off: the event
 *     form picker is unchanged (plain "Online payment", no Razorpay hint);
 *   - the picker's flag-ON states with /api/razorpay/oauth/status answered in
 *     the browser (page.route): not connected = Online disabled + "Connect
 *     Razorpay in Payouts" link; connected = "Online payment (Razorpay)"
 *     selectable with its help line.
 *
 * Writes no data: nothing is submitted, status and the paid switch are
 * answered by page.route. Persona state is never touched.
 */
test.use({ storageState: authFile("omkar") });

// next.config has trailingSlash: true - direct API requests end in "/".

async function injectPaidSwitch(page: Page, enabled: boolean) {
  await page.route("**/api/platform-settings/paid-bookings", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ paidBookingsEnabled: enabled }) })
  );
}

async function mockStatus(page: Page, body: Record<string, unknown>) {
  await page.route("**/api/razorpay/oauth/status", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) })
  );
}

// The target's real flag decides which state is asserted (previews: OFF; QA
// since 22 Dec: ON). Each branch is a real assertion; never a skip.
test("[R2] real flag: partner webhook is 404 when OFF and rejects a bad signature when ON", async ({ request }) => {
  const { razorpayConnect } = await serverFlags(request);
  const res = await request.post("/api/razorpay/oauth/webhook/", {
    data: { event: "payment.captured" },
    headers: { "x-razorpay-signature": "0".repeat(64) },
  });
  if (!razorpayConnect) {
    expect(res.status()).toBe(404);
  } else {
    // ON: the route runs and the zero signature fails closed - nothing written.
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toBe("Invalid signature");
  }
});

test("[R2] flag OFF: event form picker unchanged (plain Online payment, Coming soon, no Razorpay hint)", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await injectPaidSwitch(page, false);
  // Full test 24 Dec (run 51529529182, flaky): RAZORPAY_CONNECT is ON in QA, so
  // "Coming soon" went away once the real status loaded. Mock the flag OFF
  // ({ enabled: false }, what the status route answers when it is off), as the
  // flag-ON tests below mock it ON, and assert after the picker has read it.
  await mockStatus(page, { enabled: false });
  const statusRead = page.waitForResponse((r) => /\/api\/razorpay\/oauth\/status/.test(r.url()));
  await gotoDashboard(page, "/dashboard/organiser/events/create");
  await statusRead;
  const picker = page.getByTestId("payment-mode-picker");
  await expect(picker).toBeVisible();
  await expect(picker.locator('input[value="ONLINE"]')).toBeDisabled();
  await expect(picker.getByTestId("payment-mode-online-coming-soon")).toHaveText("Coming soon");
  await expect(picker).toContainText("Online payment");
  await expect(picker).not.toContainText("Online payment (Razorpay)");
  await expect(picker.getByTestId("payment-mode-online-needs-connect")).toHaveCount(0);
  await picker.scrollIntoViewIfNeeded();
  await picker.screenshot({ path: `test-results/r2-picker-flag-off-${vp}.png` });
});

test("[R2] flag ON (mocked), not connected: Online disabled with a Connect Razorpay in Payouts link", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await injectPaidSwitch(page, false);
  await mockStatus(page, { enabled: true, status: "NOT_CONNECTED", accountId: null, mode: "test" });
  await gotoDashboard(page, "/dashboard/organiser/events/create");
  const picker = page.getByTestId("payment-mode-picker");
  await expect(picker).toContainText("Online payment (Razorpay)");
  await expect(picker.locator('input[value="ONLINE"]')).toBeDisabled();
  await expect(picker.getByTestId("payment-mode-online-coming-soon")).toHaveCount(0);
  const hint = picker.getByTestId("payment-mode-online-needs-connect");
  await expect(hint).toContainText("Connect your Razorpay account to take online payments.");
  await expect(hint.getByRole("link", { name: "Connect Razorpay in Payouts" })).toHaveAttribute("href", /\/dashboard\/organiser\/payouts\/?$/);
  await picker.scrollIntoViewIfNeeded();
  await picker.screenshot({ path: `test-results/r2-picker-needs-connect-${vp}.png` });
});

test("[R2] flag ON (mocked), connected: Online payment (Razorpay) selectable with its help line", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await injectPaidSwitch(page, false);
  await mockStatus(page, { enabled: true, status: "CONNECTED", accountId: "acc_TestR2Conn01", mode: "test" });
  await gotoDashboard(page, "/dashboard/organiser/events/create");
  const picker = page.getByTestId("payment-mode-picker");
  const online = picker.locator('input[value="ONLINE"]');
  await expect(online).toBeEnabled();
  await online.check();
  await expect(online).toBeChecked();
  await expect(picker.getByTestId("payment-mode-online-razorpay-help")).toContainText("Ticket money goes straight to your Razorpay account");
  await expect(picker.getByTestId("payment-mode-online-needs-connect")).toHaveCount(0);
  await picker.scrollIntoViewIfNeeded();
  await picker.screenshot({ path: `test-results/r2-picker-connected-${vp}.png` });
  // Nothing was submitted: leaving the page creates no event.
});
