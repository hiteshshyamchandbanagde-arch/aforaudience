import { test, expect } from "./helpers/test";

/**
 * New-logo preview switch (Hitesh, 6 Dec 2026). The v2 logo (gold arch,
 * terracotta curtains, three birds) ships behind ?newlogo=1, OFF by
 * default. Runs at 390 (mobile-chrome) and 1440 (chromium-desktop).
 * Unit side: scripts/new-logo-preview.test.ts. Read-only (the cookie is
 * per test context). No screenshot baselines: the artwork is temporary
 * until the traced vector replaces it.
 *
 * Playwright sets navigator.webdriver, so the intro only plays here
 * because the URL carries intro=force.
 */

const mark = '[data-testid="new-logo-mark"]';

test.describe("new-logo preview switch", () => {
  test("with no flag nothing changes: no intro, no v2 mark, no cookie", async ({ page, context }) => {
    await page.goto("/events");
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0);
    await expect(page.locator(mark)).toHaveCount(0);
    await expect(page.locator("#afa-logo-cover")).toBeHidden();
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === "afa_newlogo")).toBeUndefined();
  });

  test("?newlogo=1&intro=force shows the intro, Skip closes it, header shows the v2 mark", async ({ page, context }) => {
    await page.goto("/events?newlogo=1&intro=force");
    const intro = page.locator('[data-testid="logo-intro"]');
    await expect(intro).toBeVisible();
    const skip = page.locator('[data-testid="logo-intro-skip"]');
    await expect(skip).toBeVisible();
    const box = await skip.boundingBox();
    expect(box && box.height >= 44, "Skip is at least 44 px tall").toBeTruthy();
    await skip.click();
    await expect(intro).toHaveCount(0);

    // Header mark: at least one visible v2 mark (MobileTopBar at 390, SiteNav at 1440).
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    await expect(page.locator(mark).first()).toHaveAttribute("src", "/brand/v2/mark-96.png");
    await expect(page.locator(mark).first()).toHaveAttribute("alt", "");

    // Favicon swapped to the v2 file.
    await expect(page.locator('link[rel="icon"][data-afa-newlogo="1"]').first()).toHaveAttribute("href", /\/brand\/v2\/favicon-/);

    // The cookie keeps it ON for the next page, without the flag.
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "afa_newlogo")?.value).toBe("1");
    await page.goto("/events");
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    // ...but the intro does not play again (automation, no intro=force).
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0);
  });

  test("Esc also closes the intro and the page scrolls again", async ({ page }) => {
    await page.goto("/events?newlogo=1&intro=force");
    await expect(page.locator('[data-testid="logo-intro"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  });

  test("the intro closes by itself within 5 s", async ({ page }) => {
    await page.goto("/events?newlogo=1&intro=force");
    await expect(page.locator('[data-testid="logo-intro"]')).toBeVisible();
    await expect(page.locator('[data-testid="logo-intro"]')).toHaveCount(0, { timeout: 6_000 });
  });

  test("?newlogo=0 turns it off again", async ({ page, context }) => {
    await page.goto("/events?newlogo=1");
    await expect(page.locator(`${mark}:visible`).first()).toBeVisible();
    await page.goto("/events?newlogo=0");
    await expect(page.locator(mark)).toHaveCount(0);
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === "afa_newlogo")).toBeUndefined();
  });
});
