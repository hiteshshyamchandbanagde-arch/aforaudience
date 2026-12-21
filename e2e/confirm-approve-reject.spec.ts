import type { Page, Route } from "@playwright/test";
import { test, expect, gotoDashboard, AFTER_WRITE } from "./helpers/test";
import { ADMIN_AUTH_FILE } from "./helpers/temp-admin";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-035 (Hitesh, 21 Dec) - one tap on Approve approved a venue-owner
 * application: no confirm, no undo. Every approve / reject now opens the
 * shared in-app dialog naming the action and the person.
 *
 * T8: the spec owns its data. /api/admin/approvals is mocked with a
 * throwaway applicant ("Poonam E2E", never a real QA row), and the PATCH is
 * caught by the mock, so nothing on QA changes. The other admin lists are
 * mocked empty so the page shape doesn't depend on QA's pending rows.
 *
 * Regression shape: on origin/qa the Approve click sends the PATCH at once
 * and no [data-afa-confirm-dialog] appears, so the first expect fails.
 * Runs in both projects: 390 (mobile-chrome) and 1440 (chromium-desktop).
 */
test.use({ storageState: ADMIN_AUTH_FILE });

const APPLICANT = { id: "e2e-bug2612035-vo", user: { name: "Poonam E2E", email: "poonam.e2e@example.com", createdAt: "2026-12-20T10:00:00.000Z" }, createdAt: "2026-12-20T10:00:00.000Z" };

async function mockAdminLists(page: Page) {
  const patches: unknown[] = [];
  let approved = false;
  await page.route("**/api/admin/approvals", async (route: Route) => {
    if (route.request().method() === "PATCH") {
      patches.push(route.request().postDataJSON());
      approved = true;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ organisers: [], venueOwners: approved ? [] : [APPLICANT] }),
    });
  });
  await page.route("**/api/admin/genre-requests", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pending: [] }) })
  );
  await page.route("**/api/admin/event-notes", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pending: [] }) })
  );
  return patches;
}

test("[BUG-2612-035] admin Approve asks first, names the applicant; Cancel leaves it pending, Confirm approves @needs-db", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const patches = await mockAdminLists(page);
  await gotoDashboard(page, "/dashboard/admin/feedback");

  const row = page.locator("div").filter({ hasText: "Poonam E2E" }).filter({ has: page.getByRole("button", { name: "Approve" }) }).last();
  await expect(row).toBeVisible();

  // Tap Approve: the dialog opens, names the person and the role, nothing sent yet.
  await row.getByRole("button", { name: "Approve" }).click();
  const dialog = page.locator("[data-afa-confirm-dialog]");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading")).toHaveText("Approve Poonam E2E's Venue Owner application?");
  await expect(dialog.locator("[data-afa-confirm-ok]")).toHaveText("Approve");
  expect(patches, "nothing is approved before the confirm").toHaveLength(0);

  // Cancel: still pending, nothing sent.
  await dialog.locator("[data-afa-confirm-cancel]").click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeVisible();
  expect(patches).toHaveLength(0);

  // Confirm: one PATCH, the row leaves the list.
  await row.getByRole("button", { name: "Approve" }).click();
  await dialog.locator("[data-afa-confirm-ok]").click();
  await expect.poll(() => patches.length, AFTER_WRITE).toBe(1);
  expect(patches[0]).toEqual({ type: "venueOwner", id: APPLICANT.id, action: "approve" });
  await expect(page.getByText("Poonam E2E")).toHaveCount(0, AFTER_WRITE);
});

test("[BUG-2612-035] admin Reject asks first with the destructive button @needs-db", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const patches = await mockAdminLists(page);
  await gotoDashboard(page, "/dashboard/admin/feedback");

  const row = page.locator("div").filter({ hasText: "Poonam E2E" }).filter({ has: page.getByRole("button", { name: "Reject" }) }).last();
  await row.getByRole("button", { name: "Reject" }).click();
  const dialog = page.locator("[data-afa-confirm-dialog]");
  await expect(dialog.getByRole("heading")).toHaveText("Reject Poonam E2E's Venue Owner application?");
  // Destructive = the red outline (outline-error) button: its text is the error colour, not the solid fill.
  const ok = dialog.locator("[data-afa-confirm-ok]");
  await expect(ok).toHaveText("Reject");
  const okColour = await ok.evaluate((el) => getComputedStyle(el).color);
  const errorColour = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--afa-error-bright)";
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
  expect(okColour).toBe(errorColour);
  await dialog.locator("[data-afa-confirm-cancel]").click();
  expect(patches).toHaveLength(0);
  await expect(row).toBeVisible();
});
