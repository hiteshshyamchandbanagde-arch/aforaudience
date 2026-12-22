import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-041 (22 Dec) - /verify-phone for a verified phone (e.g. landing
 * back on it right after a fresh verify) said "✓ Your phone is already
 * verified. Nothing to do here." It now confirms the number, masked
 * ("Your phone +91 ••••• 11811 is verified ✓"), with a Continue button that
 * goes back to `next`, else Profile. Off-site `next` values fall back to
 * Profile.
 *
 * Read-only (T8): signed in as Atul (verified), /api/users/me GET and
 * /api/auth/sms-otp are answered by page.route so the number is the
 * spec's own; no QA data is touched. Runs at 390 and 1440.
 */
test.use({ storageState: authFile("atul") });

const PHONE = "+919876511811";

async function stub(page: Page) {
  await page.route("**/api/auth/sms-otp**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true }) }),
  );
  await page.route("**/api/users/me", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    const body = (await res.json()) as { user: Record<string, unknown> };
    body.user = { ...body.user, phone: PHONE, isVerified: true };
    return route.fulfill({ response: res, body: JSON.stringify(body) });
  });
}

test("[BUG-2612-041] verified phone shows masked number + Continue to next", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await stub(page);
  await page.goto("/verify-phone?next=/events");
  const msg = page.getByTestId("verify-phone-verified");
  await expect(msg).toHaveText("Your phone +91 ••••• 11811 is verified ✓", { timeout: 20_000 });
  await expect(page.getByText(/Nothing to do here/)).toHaveCount(0);
  await expect(page.getByText("98765")).toHaveCount(0);
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page).toHaveURL(/\/events\/?(\?|$)/);
});

test("[BUG-2612-041] Continue goes to Profile without (or with off-site) next", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await stub(page);
  await page.goto("/verify-phone?next=//evil.example.com");
  await expect(page.getByTestId("verify-phone-verified")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: /Continue/ }).click();
  await expect(page).toHaveURL(/\/profile\/?(\?|$)/);
});
