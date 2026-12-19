import type { Page } from "@playwright/test";
import { test, expect, gotoDashboard } from "./helpers/test";
import { useRuleViewport } from "./helpers/viewports";
import { authFile } from "./helpers/personas";

/**
 * BUG-2609-069 - Seat Map Builder "add a level" asks in the app's own
 * dialog (src/components/ConfirmDialog.tsx usePrompt), never the
 * browser's window.prompt(). A blank name is blocked inside the dialog
 * with an inline error (it used to close and toast afterwards); typing a
 * name and pressing Enter adds the level and makes it the active tab.
 *
 * FC Road Comedy Hall (Vinayak, not frozen, General Admission on QA):
 * the test switches the builder to Numbered Seating locally only. Nothing
 * is saved (no Save click); the autosaved draft lives in this test's own
 * browser context and goes with it (T6). Fails on any native dialog.
 */

const GA_VENUE = "qa-demo-venue-full-2";

function failOnNativeDialog(page: Page) {
  const seen: string[] = [];
  page.on("dialog", (d) => {
    seen.push(`${d.type()}: ${d.message()}`);
    void d.dismiss();
  });
  return seen;
}

test.describe("Seat Map Builder add level", () => {
  test.use({ storageState: authFile("vinayak") });

  test("[BUG-2609-069] adding a level opens the in-app dialog; blank is blocked inline; a name is added", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const native = failOnNativeDialog(page);
    await gotoDashboard(page, `/dashboard/venue/${GA_VENUE}/seat-map/`);
    await page.getByRole("button", { name: "Numbered Seating" }).click();

    await page.getByRole("button", { name: /more than one level/ }).click();
    const dialog = page.locator("[data-afa-confirm-dialog]").getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { level: 2 })).toHaveText("Add a level");
    const input = dialog.getByRole("textbox");
    await expect(input, "focus starts in the name field").toBeFocused();

    // Blank (spaces only) + Enter: the dialog stays, with the inline error.
    await input.fill("   ");
    await input.press("Enter");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-afa-confirm-input-error]")).toHaveText("Level name cannot be empty.");
    await expect(input).toHaveAttribute("aria-invalid", "true");

    // Typing clears the error; Enter saves.
    await input.fill("Balcony");
    await expect(dialog.locator("[data-afa-confirm-input-error]")).toHaveCount(0);
    await input.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Balcony", exact: true }).first()).toBeVisible();

    // Esc cancels: a second add closes without adding anything.
    await page.getByRole("button", { name: "+ Add level" }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    expect(native, "no native browser dialog").toEqual([]);
  });
});
