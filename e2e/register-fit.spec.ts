import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { PHONE } from "./helpers/viewports";
import en from "../src/lib/i18n/dictionaries/en";

/**
 * GEN-2609-002: Register on a ~1440x864 laptop window. The form was 171 px
 * taller than the window (1035 px; 1140 px with the Google button), so the
 * whole page scrolled. On desktop, Register's AuthLayout is `compact`: no
 * page padding (sm:py-16 had outranked lg:p-0: 64 px above and below),
 * 24 px column padding instead of 64, and tighter gaps inside the form
 * (.afa-auth-compact in globals.css). Nothing removed or reordered.
 *
 *   - 1440x864: with the Google button off, the page fits the window. The
 *     Google button and its "or" divider (when QA has them on) are the only
 *     thing allowed to add height; that part scrolls with the page.
 *   - Never an inner scroll box: no element in the form scrolls by itself.
 *   - Field order unchanged.
 *   - 390: the phone layout is untouched (the compact gaps are desktop-only).
 *   - Login keeps its 64 px desktop padding.
 * Signed out, read-only: nothing is submitted.
 */

const LAPTOP = { width: 1440, height: 864 };
const FIELD_ORDER = ["fullName", "username", "email", "phoneNumber", "password", "confirm"];

// Overlays that are not the form: the phone top bar (fixed; it shows the
// visitor's located city), the chat button, and a Vercel preview's toolbar.
// Hidden just before the screenshot (the page is not used afterwards, or
// is navigated away from).
const HIDE_OVERLAYS = "header, .afa-support-chat-btn, vercel-live-feedback { visibility: hidden !important; }";

/**
 * Opens Register and waits until the form is at its final height.
 *
 * The phone field's hint (registerPage.otpHint, 24 px with its margin) is
 * rendered only once RegisterForm's async GET /api/auth/sms-otp resolves
 * with `enabled: true`. Waiting for the inputs and fonts alone raced that
 * fetch: a cold function for the route lost every time and the card was
 * measured 24 px short (nightly red, mobile-chrome, Dec 2026). So: wait for
 * the flag response, then for the hint itself (or its absence when off).
 * Returns the flag so callers can tell which state they measured.
 *
 * The form fetches "/api/auth/sms-otp" and trailingSlash answers that with a
 * 308 to "/api/auth/sms-otp/": that redirect is not the flag. Taking it as
 * the flag read "off", passed "no hint" at once and shot the card 24 px
 * short (register-fit:73, mobile-chrome, 8 Dec). Wait for the final answer.
 */
async function openRegister(page: Page): Promise<boolean> {
  const flag = page.waitForResponse(
    (r) => /\/api\/auth\/sms-otp\/?$/.test(new URL(r.url()).pathname) && !(r.status() >= 300 && r.status() < 400),
    { timeout: 20_000 }
  );
  await page.goto("/register/");
  const res = await flag;
  const enabled = res.ok() && (await res.json().catch(() => null))?.enabled === true;
  await expect(page.locator('input[name="confirm"]')).toBeVisible({ timeout: 20_000 });
  const hint = page.getByText(en.registerPage.otpHint, { exact: true });
  if (enabled) await expect(hint, "SMS OTP is on: the phone hint is shown").toBeVisible();
  else await expect(hint, "SMS OTP is off: no phone hint").toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  return enabled;
}

async function fieldOrder(page: Page) {
  return page.locator("main input[name]").evaluateAll((els) => els.map((el) => el.getAttribute("name")).filter((n) => n !== null));
}

/** Elements inside <main> that scroll on their own (an inner scroll box). */
async function innerScrollBoxes(page: Page) {
  return page.locator("main").evaluate((main) =>
    [main, ...Array.from(main.querySelectorAll("*"))]
      .filter((el) => {
        const s = getComputedStyle(el);
        return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1;
      })
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 80))
  );
}

test("[GEN-2609-002] Register fits a 1440x864 window (phone layout unchanged at 390); no inner scroll box; field order unchanged", async ({ page, isMobile }) => {
  if (isMobile) {
    await page.setViewportSize(PHONE);
    await openRegister(page);
    expect(await fieldOrder(page), "fields in their usual order").toEqual(FIELD_ORDER);
    expect(await innerScrollBoxes(page), "no inner scroll box").toEqual([]);
    // The compact gaps are desktop-only: the phone card keeps its 40 px padding.
    const card = page.locator('main input[name="fullName"]').locator("xpath=ancestor::div[contains(@style, 'border-radius')][1]");
    expect(await card.evaluate((el) => getComputedStyle(el).paddingTop), "phone card padding unchanged").toBe("40px");
    await page.addStyleTag({ content: HIDE_OVERLAYS });
    await expect(card).toHaveScreenshot("register-card-390.png", { animations: "disabled" });
    return;
  }

  await page.setViewportSize(LAPTOP);
  await openRegister(page);

  expect(await fieldOrder(page), "fields in their usual order").toEqual(FIELD_ORDER);
  expect(await innerScrollBoxes(page), "no inner scroll box").toEqual([]);

  const m = await page.evaluate(() => {
    const google = Array.from(document.querySelectorAll("main button")).find((b) => /google/i.test(b.textContent || ""));
    // The Google button plus the "or" divider after it, margins included.
    let googleBlock = 0;
    if (google) {
      const divider = google.nextElementSibling as HTMLElement | null;
      const top = google.getBoundingClientRect().top;
      const bottom = divider ? divider.getBoundingClientRect().bottom + parseFloat(getComputedStyle(divider).marginBottom) : google.getBoundingClientRect().bottom;
      googleBlock = bottom - top;
    }
    return { page: document.documentElement.scrollHeight, window: innerHeight, googleBlock: Math.ceil(googleBlock) };
  });
  test.info().annotations.push({ type: "register height", description: JSON.stringify(m) });
  expect(m.page - m.googleBlock, `form fits ${LAPTOP.height} px (page ${m.page}, Google block ${m.googleBlock})`).toBeLessThanOrEqual(m.window);

  // With the Google button off, Create Account is on screen without scrolling.
  if (m.googleBlock === 0) {
    await expect(page.getByRole("button", { name: "Create Account", exact: true })).toBeInViewport({ ratio: 1 });
  }

  // Desktop spacing really is the compact set.
  const column = page.locator("main > div").first();
  expect(await column.evaluate((el) => getComputedStyle(el).paddingTop), "Register column padding").toBe("24px");
  await page.addStyleTag({ content: HIDE_OVERLAYS });
  await expect(column).toHaveScreenshot("register-1440x864.png", { animations: "disabled" });

  // Login keeps the usual 64 px.
  await page.goto("/login/");
  await expect(page.locator('input[type="password"]').first()).toBeVisible({ timeout: 20_000 });
  expect(await page.locator("main > div").first().evaluate((el) => getComputedStyle(el).paddingTop), "Login unchanged").toBe("64px");
});

// Regression for the nightly red above: hold the real /api/auth/sms-otp
// response back ~3 s (a cold function) and check that openRegister()
// returns only once the hint is on screen. The check is instantaneous
// (isVisible, no retry), so a helper that returned on inputs + fonts alone
// would hand back a card 24 px short and this would fail.
test("[GEN-2609-002] the card is measured only after the SMS OTP flag arrives", async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? PHONE : LAPTOP);
  await page.route("**/api/auth/sms-otp", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    await route.fulfill({ response });
  });
  const enabled = await openRegister(page);
  test.info().annotations.push({ type: "sms otp enabled", description: String(enabled) });
  const hint = page.getByText(en.registerPage.otpHint, { exact: true });
  expect(await hint.isVisible(), enabled ? "hint already shown when openRegister returns" : "no hint while SMS OTP is off").toBe(enabled);
});

// Regression for register-fit:73 red on mobile-chrome (#804 run 48008992510,
// 8 Dec): next.config has trailingSlash, so the form's
// fetch("/api/auth/sms-otp") first gets a 308 to "/api/auth/sms-otp/".
// openRegister() took that 308 as the flag response: not ok() -> "SMS OTP
// off" -> "no hint" passed at once -> the card was shot 24 px short while
// the real response was still pending. Here the 308 is passed through as-is
// and the redirected request is held ~3 s, so a helper that stops at the
// redirect returns the wrong flag before the hint is on screen.
test("[GEN-2609-002] openRegister waits past the trailing-slash 308 for the real SMS OTP flag", async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? PHONE : LAPTOP);
  // Playwright's page.route never sees a redirect's follow-up request, so
  // the real answer is held at the response stage over CDP (both projects
  // are Chromium). The 308 itself goes through untouched.
  let realFlag: boolean | null = null;
  let redirected = false;
  page.on("response", (r) => {
    if (/\/api\/auth\/sms-otp$/.test(new URL(r.url()).pathname) && r.status() === 308) redirected = true;
  });
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Fetch.requestPaused", async (e: { requestId: string; responseStatusCode?: number }) => {
    if (e.responseStatusCode === 200) {
      const body = (await cdp.send("Fetch.getResponseBody", { requestId: e.requestId })) as { body: string; base64Encoded: boolean };
      const text = body.base64Encoded ? Buffer.from(body.body, "base64").toString() : body.body;
      const parsed = (() => { try { return JSON.parse(text); } catch { return null; } })();
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      realFlag = parsed?.enabled === true;
    }
    await cdp.send("Fetch.continueRequest", { requestId: e.requestId }).catch(() => {});
  });
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/auth/sms-otp/", requestStage: "Response" }] });
  const enabled = await openRegister(page);
  test.info().annotations.push({ type: "sms otp", description: JSON.stringify({ redirected, realFlag, enabled }) });
  expect(realFlag, "the real (post-redirect) flag response had arrived when openRegister returned").not.toBeNull();
  expect(enabled, "openRegister reports the real flag, not the 308").toBe(realFlag);
  const hint = page.getByText(en.registerPage.otpHint, { exact: true });
  expect(await hint.isVisible(), "hint state matches the real flag when openRegister returns").toBe(realFlag);
});
