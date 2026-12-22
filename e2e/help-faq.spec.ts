import { test, expect } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";

/**
 * GEN-2612-009 (22 Dec 2026) - /help FAQ page behind FLAG_FAQ.
 *
 * The flag is a server env var, so a spec can't turn it on for one run. The
 * target's /api/flags says which state it is in and the spec checks that
 * state (never a skip):
 *   OFF - /help and /faq are 404, and no "Help & FAQ" link is on the homepage
 *         footer or the sign-in page.
 *   ON  - /help renders every section, the accordion opens and closes, a deep
 *         link (#login) opens that section, /faq lands on /help, and the
 *         footer + sign-in entry points point at the right anchors.
 * Guest only; nothing is written. 390 and 1440 (one project each).
 */

test.use({ storageState: { cookies: [], origins: [] } });

async function faqOn(request: import("@playwright/test").APIRequestContext): Promise<boolean> {
  const res = await request.get("/api/flags/");
  expect(res.status(), "/api/flags status").toBe(200);
  const body = await res.json();
  expect(typeof body.faq, "/api/flags faq is a boolean").toBe("boolean");
  return body.faq;
}

test("help page follows FLAG_FAQ (404 when off; sections, accordion, deep link when on)", async ({ page, request, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const on = await faqOn(request);

  if (!on) {
    expect((await request.get("/help/", { maxRedirects: 0 })).status(), "/help while FLAG_FAQ is off").toBe(404);
    expect((await request.get("/faq/", { maxRedirects: 0 })).status(), "/faq while FLAG_FAQ is off").toBe(404);
    await page.goto("/");
    await expect(page.locator('footer a[href="/help/"]')).toHaveCount(0);
    await page.goto("/login/");
    await expect(page.getByTestId("login-faq-link")).toHaveCount(0);
    return;
  }

  const res = await page.goto("/help/");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "Help & FAQ" })).toBeVisible();
  for (const id of ["alerts", "booking", "artists", "organisers", "login", "contact"]) {
    await expect(page.locator(`section#${id}`), `section #${id}`).toHaveCount(1);
  }

  // Accordion: closed by default, opens and closes on tap.
  const q = page.getByRole("button", { name: "How do I book a show?" });
  await expect(q).toHaveAttribute("aria-expanded", "false");
  await q.click();
  await expect(q).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#booking-how-answer")).toBeVisible();
  await q.click();
  await expect(page.locator("#booking-how-answer")).toBeHidden();
  await page.screenshot({ path: `test-results/help-faq-${isMobile ? 390 : 1440}.png`, fullPage: true });

  // Deep link opens the whole section.
  await page.goto("/help/#login");
  await expect(page.getByRole("button", { name: "I forgot my password." })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: "How do I book a show?" })).toHaveAttribute("aria-expanded", "false");

  // Alias and entry points.
  await page.goto("/faq/");
  await expect(page).toHaveURL(/\/help\/?$/);
  await page.goto("/");
  await expect(page.locator('footer a[href="/help/"]')).toHaveCount(1);
  await page.goto("/login/");
  await expect(page.getByTestId("login-faq-link")).toHaveAttribute("href", "/help/#login");
});
