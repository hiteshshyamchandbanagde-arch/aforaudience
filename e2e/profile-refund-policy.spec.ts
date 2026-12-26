import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { authFile, type PersonaKey } from "./helpers/personas";
import { ADMIN_AUTH_FILE } from "./helpers/temp-admin";
import { serverFlags } from "./helpers/flags";

/**
 * Batch 4 A2 item 7 (25 Dec 2026) - "there is no refund policy?": on a phone
 * the only general link was the small print at the foot of the home page.
 * Profile's Quick links now end with "Refund & Cancellation" for every role
 * (phone size; hidden at 1440, where the footer has it), and Help & FAQ links
 * it under its title. Opened from Profile in the installed iPhone app, the
 * policy page has the back arrow, and it returns to Profile.
 * Read-only: nothing is written, persona state untouched.
 */

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const ROLES: { name: string; storage: string }[] = [
  ...(["atul", "omkar", "vinayak", "hrithik"] as PersonaKey[]).map((k) => ({ name: k, storage: authFile(k) })),
  { name: "admin", storage: ADMIN_AUTH_FILE },
];

const row = (page: Page) => page.locator("[data-afa-quick-links]").getByRole("link", { name: "Refund & Cancellation" });

for (const r of ROLES) {
  test.describe(`refund policy from Profile (${r.name})`, () => {
    test.use({ storageState: r.storage, userAgent: IPHONE_UA });

    test(`[B4-A2] ${r.name}: Profile -> Refund & Cancellation -> back to Profile`, async ({ page, isMobile }) => {
      await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true });
      });
      await page.goto("/profile");
      if (!isMobile) {
        await expect(page.locator("[data-afa-quick-links]").first()).toBeAttached({ timeout: 20_000 });
        await expect(row(page)).toBeHidden();
        return;
      }
      await expect(row(page)).toBeVisible({ timeout: 20_000 });
      await row(page).click();
      await expect(page).toHaveURL(/\/refund-policy\/?$/);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(/Refund/i);
      const arrow = page.locator("[data-afa-top-bar] [data-afa-ios-back]");
      await expect(arrow).toBeVisible();
      await arrow.click();
      await expect(page).toHaveURL(/\/profile\/?$/);
    });
  });
}

test("[B4-A2] Help & FAQ links the refund policy (when FLAG_FAQ is on; 404 page otherwise)", async ({ page, request }) => {
  const { faq } = await serverFlags(request);
  if (!faq) {
    expect((await request.get("/help/", { maxRedirects: 0 })).status()).toBe(404);
    return;
  }
  await page.goto("/help/");
  const link = page.locator("[data-afa-help-refund-policy]");
  await expect(link).toHaveText("Refund & Cancellation");
  await link.click();
  await expect(page).toHaveURL(/\/refund-policy\/?$/);
});
