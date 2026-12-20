import type { Page } from "@playwright/test";
import { test, expect, gotoDashboard } from "./helpers/test";
import { useRuleViewport, isTopmostAtCentre } from "./helpers/viewports";
import { authFile } from "./helpers/personas";

/**
 * BUG-2612-027 - overlaps and hints, at 390 and 1440.
 *
 * 1. The floating support chat button (.afa-support-chat-btn) is not on
 *    /register, /login, /verify-phone or over the welcome sequence; on
 *    Profile the last field scrolls clear of it.
 * 2. The /register username placeholder fits its box (it was cut off at
 *    390); the "not shown publicly" note is a hint under the field.
 * 3. <html lang> matches the UI language from load, for English and for a
 *    saved Hindi pick, on a page and on the welcome screen (Chrome judged
 *    pages by a stale lang and offered to translate).
 *
 * Owns its data (docs/testing-rules.md T8): the welcome sequence is shown
 * by rewriting only this page's /api/auth/session (onboardedAt: null, as
 * welcome-brand.spec.ts does); the Hindi pick lives in this context's
 * localStorage only. Nothing is written to QA.
 */

const CHAT_BTN = '.afa-support-chat-btn:not([aria-hidden="true"])';

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const path of ["/register/", "/login/", "/verify-phone/"]) {
    test(`[BUG-2612-027] no chat button on ${path}`, async ({ page, isMobile }) => {
      await useRuleViewport(page, isMobile);
      await page.goto(path);
      await settle(page);
      await expect(page.locator(CHAT_BTN)).toHaveCount(0);
    });
  }

  test("[BUG-2612-027] the username placeholder fits and the privacy note is a hint", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await page.goto("/register/");
    const input = page.locator('input[name="username"]');
    await expect(input).toBeVisible();
    await expect(input).toHaveAttribute("placeholder", "e.g. hitesh_21");
    await expect(page.locator("[data-afa-username-hint]")).toHaveText("Not shown publicly, separate from your name");

    // Placeholder text width vs the input's content box, in the input's own font.
    const fit = await input.evaluate((el: HTMLInputElement) => {
      const cs = getComputedStyle(el);
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const text = ctx.measureText(el.placeholder).width;
      const box = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return { text, box };
    });
    expect(fit.text, `placeholder ${fit.text}px in a ${fit.box}px box`).toBeLessThanOrEqual(fit.box);
    await page.screenshot({ path: `test-results/bug-2612-027-register-${isMobile ? 390 : 1440}.png` });
  });

  test("[BUG-2612-027] html lang is en on an English page", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await page.goto("/events/");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await settle(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("[BUG-2612-027] html lang is hi from load when Hindi is the saved language", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await page.addInitScript(() => localStorage.setItem("afa-locale", "hi"));
    const langs: string[] = [];
    await page.exposeFunction("__afaLang", (l: string) => langs.push(l));
    await page.addInitScript(() => {
      new MutationObserver(() => (window as unknown as { __afaLang: (l: string) => void }).__afaLang(document.documentElement.lang)).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ["lang"],
      });
    });
    await page.goto("/events/", { waitUntil: "domcontentloaded" });
    // Before hydration: the pre-paint script already set it.
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("hi");
    await settle(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "hi");
    // It never flipped back to English on the way (the old mount effect did).
    expect(langs.filter((l) => l !== "hi"), `lang changes: ${langs.join(",")}`).toEqual([]);
  });
});

test.describe("signed in", () => {
  test.use({ storageState: authFile("atul") });

  test("[BUG-2612-027] welcome screen: no chat button and html lang en", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await page.route("**/api/auth/session**", async (route) => {
      const res = await route.fetch();
      const body = await res.json().catch(() => null);
      if (body?.user) {
        body.user.onboardedAt = null;
        body.user.needsPhoneVerification = false;
      }
      await route.fulfill({ response: res, json: body });
    });
    await page.goto("/events/");
    await expect(page.locator("[data-afa-welcome-sequence]")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(CHAT_BTN)).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.screenshot({ path: `test-results/bug-2612-027-welcome-${isMobile ? 390 : 1440}.png` });
  });

  test("[BUG-2612-027] profile: the last field scrolls clear of the chat button", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await gotoDashboard(page, "/profile/");
    await expect(page.locator("main[data-afa-chat-clearance]")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const fields = page.locator("main[data-afa-chat-clearance] :is(input, select, textarea, button):visible");
    const last = fields.last();
    await last.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await isTopmostAtCentre(last), "the last control is not under the chat button").toBe(true);
    await page.screenshot({ path: `test-results/bug-2612-027-profile-${isMobile ? 390 : 1440}.png` });
  });
});
