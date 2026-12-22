import { test, expect } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * GEN-2612-013 (22 Dec 2026) - install + notifications prompt after sign-in,
 * flag INSTALL_PROMPT. Which step shows on which phone is unit-tested
 * (scripts/install-prompt.test.ts: promptStep); this spec checks the page:
 *   OFF - signed in, the prompt never renders.
 *   ON  - signed in on desktop Chromium the only possible step is
 *         "notifications" (or none when the browser already decided);
 *         "Not now" hides it and it stays hidden after a reload (7 days).
 * Signed out it never renders either way. Atul (audience); only this
 * test's localStorage is written. 390 and 1440 (one project each).
 */

async function installPromptOn(request: import("@playwright/test").APIRequestContext): Promise<boolean> {
  const res = await request.get("/api/flags/");
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(typeof body.installPrompt).toBe("boolean");
  return body.installPrompt;
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("no post-sign-in prompt for a guest", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await page.goto("/events/");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("post-signin-prompt")).toHaveCount(0);
  });
});

test.describe("signed in", () => {
  test.use({ storageState: authFile("atul") });
  test("prompt follows FLAG_INSTALL_PROMPT; Not now is remembered", async ({ page, request, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const on = await installPromptOn(request);
    await page.goto("/events/");
    await page.waitForLoadState("networkidle");
    const prompt = page.getByTestId("post-signin-prompt");

    if (!on) {
      await expect(prompt).toHaveCount(0);
      return;
    }

    const permission = await page.evaluate(() => ("Notification" in window ? Notification.permission : "unsupported"));
    if (permission !== "default") {
      await expect(prompt).toHaveCount(0);
      return;
    }
    await expect(prompt).toBeVisible();
    await expect(prompt).toHaveAttribute("data-step", "notifications");
    await expect(prompt.getByRole("button", { name: "Allow notifications" })).toBeVisible();
    await page.screenshot({ path: `test-results/install-prompt-${isMobile ? 390 : 1440}.png` });
    await prompt.getByRole("button", { name: "Not now" }).click();
    await expect(prompt).toHaveCount(0);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(prompt).toHaveCount(0);
  });
});
