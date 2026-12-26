import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-059 (Hitesh 22 Dec 2026) - a partner's Profile Quick Links listed
 * Dashboard and Messages, which their phone bar already has (BUG-2612-033).
 * Partners' Quick Links are now Saved only (plus Help & FAQ when FLAG_FAQ is
 * on), then the phone-only refund row (batch 4 A2 item 7). The flag is mocked off here through /api/flags so the spec owns its
 * precondition (T8). Audience Quick Links are unchanged (covered by
 * partner-dashboard-tab.spec.ts and scripts/tabs-for.test.ts).
 *
 * Omkar (organiser), 390 and 1440. Read-only.
 */

test.use({ storageState: authFile("omkar") });

test("[BUG-2612-059] organiser /profile Quick Links show Saved only (FAQ flag off)", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.route("**/api/flags**", async (route) => {
    const res = await route.fetch();
    const body = await res.json().catch(() => ({}));
    await route.fulfill({ response: res, json: { ...body, faq: false } });
  });
  await page.goto("/profile/");
  const links = page.locator("[data-afa-quick-links] a");
  await expect(page.locator('[data-afa-quick-links] a[href="/saved/"]')).toBeVisible();
  // Batch 4 A2 item 7 - changed test (was count 1): every role's list now
  // ends with "Refund & Cancellation", a phone-only row (hidden at 1440,
  // where the footer has it). So Saved, then the refund row, nothing else.
  await expect(links).toHaveCount(2);
  await expect(links.nth(1)).toHaveAttribute("href", "/refund-policy/");
  if (isMobile) await expect(links.nth(1)).toBeVisible();
  else await expect(links.nth(1)).toBeHidden();
  await expect(page.locator('[data-afa-quick-links] a[href*="/dashboard"]')).toHaveCount(0);
  await page.locator("[data-afa-quick-links]").screenshot({ path: test.info().outputPath(`quick-links-${isMobile ? 390 : 1440}.png`) });
});
