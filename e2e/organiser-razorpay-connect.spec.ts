import { test, expect, gotoDashboard, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Page } from "@playwright/test";

/**
 * R1 / GEN-2612-014 (22 Dec 2026) - organiser "Connect Razorpay" (OAuth) is
 * behind the server flag RAZORPAY_CONNECT (FLAG_RAZORPAY_CONNECT, default
 * OFF). The flag can't be set ON for a CI preview and the OAuth round trip
 * only completes on QA, so the server side is covered by
 * scripts/razorpay-oauth.test.ts + scripts/token-crypto.test.ts. This spec:
 *   - flag OFF (the real preview): /api/razorpay/oauth/start, /callback and
 *     /disconnect are 404, /status says { enabled: false }, and Payouts still
 *     shows the old Route "Razorpay account ID" form with no Connect card;
 *   - the card's client states with /api/razorpay/oauth/status answered in
 *     the browser (page.route; nothing on QA is changed): not connected,
 *     connected (+ Disconnect through the confirm dialog), needs reconnect,
 *     and the ?razorpay=connected return toast.
 *
 * Writes no data: payout-account, status, disconnect and start are all
 * answered by page.route. Persona state is never touched.
 */
test.use({ storageState: authFile("omkar") });

// next.config has trailingSlash: true - API paths here end in "/" so a
// request is never answered by the 308 to the slashed path.

const OLD_PAYOUT = { linked: false, accountId: null, status: null, enabled: true };

async function mockOldPayout(page: Page) {
  await page.route("**/api/organiser/payout-account", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(OLD_PAYOUT) })
  );
}

async function mockStatus(page: Page, body: Record<string, unknown>) {
  await page.route("**/api/razorpay/oauth/status", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) })
  );
}

test("[R1] flag OFF: OAuth start / callback / disconnect are 404 and status reports disabled", async ({ request }) => {
  expect((await request.get("/api/razorpay/oauth/start/", { maxRedirects: 0 })).status()).toBe(404);
  expect((await request.get("/api/razorpay/oauth/callback/?code=x&state=y", { maxRedirects: 0 })).status()).toBe(404);
  expect((await request.post("/api/razorpay/oauth/disconnect/")).status()).toBe(404);
  const status = await request.get("/api/razorpay/oauth/status/");
  expect(status.ok()).toBe(true);
  expect(await status.json()).toEqual({ enabled: false });
});

test("[R1] flag OFF: Payouts page unchanged (old Route form, no Connect card)", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await mockOldPayout(page);
  await gotoDashboard(page, "/dashboard/organiser/payouts/");
  const main = page.getByRole("main");
  await expect(main.locator("h1[data-afa-page-title]")).toHaveText("Direct Payouts");
  await expect(main.getByPlaceholder("acc_XXXXXXXXXXXXXX")).toBeVisible();
  await expect(main.getByRole("button", { name: "Link account" })).toBeVisible();
  await expect(page.getByTestId("rzp-connect-card")).toHaveCount(0);
  await expect(main.getByText("Connect your Razorpay account")).toHaveCount(0);
  await page.screenshot({ path: `test-results/r1-payouts-flag-off-${vp}.png`, fullPage: true });
});

test("[R1] flag ON (mocked), not connected: Connect card explains, hides the old form, and Connect goes to /start", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await mockOldPayout(page);
  await mockStatus(page, { enabled: true, status: "NOT_CONNECTED", accountId: null, mode: "test" });
  let started = false;
  await page.route("**/api/razorpay/oauth/start", (route) => {
    started = true;
    return route.fulfill({ status: 200, contentType: "text/plain", body: "start" });
  });
  await gotoDashboard(page, "/dashboard/organiser/payouts/");
  const card = page.getByTestId("rzp-connect-card");
  await expect(card).toHaveAttribute("data-state", "not-connected");
  await expect(card).toContainText("Connect your Razorpay account");
  await expect(card).toContainText("Ticket money goes straight to your own Razorpay account. AforAudience never holds it.");
  await expect(page.getByPlaceholder("acc_XXXXXXXXXXXXXX")).toHaveCount(0);
  await hideFloatingOverlays(page);
  await card.screenshot({ path: `test-results/r1-connect-card-not-connected-${vp}.png` });
  await card.getByRole("button", { name: "Connect Razorpay" }).click();
  await expect.poll(() => started).toBe(true);
});

test("[R1] flag ON (mocked), connected: shows account + Test mode; Disconnect asks first, then shows Connect again", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await mockOldPayout(page);
  await mockStatus(page, { enabled: true, status: "CONNECTED", accountId: "acc_TestR1Conn01", mode: "test" });
  let disconnects = 0;
  await page.route("**/api/razorpay/oauth/disconnect", (route) => {
    disconnects++;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, status: "NOT_CONNECTED", accountId: null, mode: "test" }) });
  });
  await gotoDashboard(page, "/dashboard/organiser/payouts/");
  const card = page.getByTestId("rzp-connect-card");
  await expect(card).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("rzp-connected-line")).toHaveText("Connected · Razorpay account acc_TestR1Conn01 · Test mode");
  await hideFloatingOverlays(page);
  await card.screenshot({ path: `test-results/r1-connect-card-connected-${vp}.png` });

  // Cancel: nothing is sent.
  await card.getByRole("button", { name: "Disconnect" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Disconnect your Razorpay account?");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(disconnects).toBe(0);

  // Confirm: one POST, card goes back to Connect.
  await card.getByRole("button", { name: "Disconnect" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(card).toHaveAttribute("data-state", "not-connected");
  expect(disconnects).toBe(1);
});

test("[R1] flag ON (mocked), needs reconnect: orange Reconnect card", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await useRuleViewport(page, isMobile);
  await mockOldPayout(page);
  await mockStatus(page, { enabled: true, status: "NEEDS_RECONNECT", accountId: "acc_TestR1Conn01", mode: "test" });
  await gotoDashboard(page, "/dashboard/organiser/payouts/");
  const card = page.getByTestId("rzp-connect-card");
  await expect(card).toHaveAttribute("data-state", "needs-reconnect");
  await expect(card).toContainText("Reconnect your Razorpay account");
  await expect(card.getByRole("button", { name: "Reconnect" })).toBeVisible();
  await hideFloatingOverlays(page);
  await card.screenshot({ path: `test-results/r1-connect-card-reconnect-${vp}.png` });
});

test("[R1] flag ON (mocked): back from Razorpay with ?razorpay=connected shows the success toast and drops the param", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await mockOldPayout(page);
  await mockStatus(page, { enabled: true, status: "CONNECTED", accountId: "acc_TestR1Conn01", mode: "test" });
  await gotoDashboard(page, "/dashboard/organiser/payouts/?razorpay=connected");
  await expect(page.getByText("Razorpay account connected.")).toBeVisible();
  await expect(page).not.toHaveURL(/razorpay=/);
});
