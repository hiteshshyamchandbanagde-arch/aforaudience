import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B3 FIX-1 (23 Dec 2026) - the buyer's scan must not use up a guest's seat.
 * Door screen side. All data is answered by page.route (T8): no QA rows are
 * read or written, persona state is never touched.
 *   - buyer QR on a 2-seat booking with an accepted guest: "Admit 1 of 2",
 *     the guest is listed "not in yet" with a Check in button, and the banner
 *     stays (no 4 s auto-dismiss) so a group arriving together can go in;
 *   - Check in from the banner calls the companion route and the row turns
 *     "in at 6:05 pm";
 *   - scanning the buyer QR again shows "Already checked in at 6:05 pm." with
 *     the same guest list.
 * The seat rule itself (buyer first / guest first / together / 3 seats /
 * re-scan / cancelled / tag after check-in) is scripts/guest-seat.test.ts.
 */

const EVENT = "evt-b3-door";
const AT = "2026-12-24T12:35:00.000Z"; // 6:05 pm IST
const guest = { id: "tag-atul", name: "Atul", checkedInAt: null as string | null };

test.describe("B3 FIX-1 door: buyer scan lists accepted guests", () => {
  test.use({ storageState: authFile("omkar") });

  test("[B3-FIX1] buyer scan admits 1 of 2, guest checked in from the banner, re-scan shows the list", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    let scans = 0;
    let companionCalls = 0;
    await page.route(`**/api/events/${EVENT}/owner**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: EVENT, title: "B3 Door Show" }) })
    );
    await page.route(`**/api/events/${EVENT}/attendees**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 0, checkedIn: 0, attendees: [] }) })
    );
    await page.route(`**/api/events/${EVENT}/checkin/companion**`, (route) => {
      companionCalls++;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, attendeeName: "Atul", checkedInAt: AT }) });
    });
    await page.route(`**/api/events/${EVENT}/checkin`, (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 1, checkedIn: scans > 0 ? 1 : 0, people: 2, checkedInPeople: scans > 0 ? 1 : 0 }) });
      }
      scans++;
      const body = scans === 1
        ? { ok: true, attendeeName: "Omkar", seats: { General: 2 }, admit: 1, guests: [guest], message: "Admit 1 of 2. 1 seat is for named guests.", checkedInAt: AT }
        : { ok: false, reason: "ALREADY_CHECKED_IN", message: "Already checked in at 6:05 pm.", attendeeName: "Omkar", seats: { General: 2 }, checkedInAt: AT, guests: [{ ...guest, checkedInAt: AT }] };
      return route.fulfill({ status: scans === 1 ? 200 : 409, contentType: "application/json", body: JSON.stringify(body) });
    });

    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT}/checkin`);
    const input = page.getByPlaceholder("e.g., AFA-7K3M-Q9TX");
    await expect(input).toBeVisible({ timeout: 20_000 });

    // Buyer QR first: only the buyer's seat; Atul still expected.
    await input.fill("AFA-2345-6789");
    await page.getByRole("button", { name: "Check In", exact: true }).click();
    const banner = page.locator("[data-afa-checkin-result]");
    await expect(banner).toHaveAttribute("data-afa-checkin-result", "ok");
    await expect(banner).toContainText("Admit 1 of 2. 1 seat is for named guests.");
    const row = banner.locator('[data-afa-checkin-guest]');
    await expect(row).toHaveAttribute("data-afa-checkin-guest", "expected");
    await expect(row).toContainText("Atul: not in yet");
    await page.screenshot({ path: `test-results/b3-door-buyer-scan-${vp}.png`, fullPage: false });

    // Banner with guests does not auto-dismiss after 4 s.
    await page.waitForTimeout(4500);
    await expect(banner).toBeVisible();

    // Check Atul in from the banner (companion route, same lock).
    await row.getByRole("button", { name: "Check in", exact: true }).click();
    await expect(row).toHaveAttribute("data-afa-checkin-guest", "in");
    await expect(row).toContainText("Atul: in at 6:05 pm");
    expect(companionCalls).toBe(1);
    await expect(banner).toBeVisible();

    // Re-scan of the buyer QR: time + the same list.
    await banner.click();
    await expect(banner).toHaveCount(0);
    await input.fill("AFA-2345-6789");
    await page.getByRole("button", { name: "Check In", exact: true }).click();
    await expect(banner).toHaveAttribute("data-afa-checkin-result", "ALREADY_CHECKED_IN");
    await expect(banner).toContainText("Already checked in at 6:05 pm.");
    await expect(banner.locator('[data-afa-checkin-guest="in"]')).toContainText("Atul: in at 6:05 pm");
    await page.screenshot({ path: `test-results/b3-door-rescan-${vp}.png`, fullPage: false });
  });
});
