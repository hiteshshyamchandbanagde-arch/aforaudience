import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B7 FIX-1 (Hitesh, 23 Dec 2026) - pay at the door: whoever enters first,
 * buyer or guest, pays for the whole booking. Door screen side. All data is
 * answered by page.route (T8): no QA rows are read or written, persona
 * state is never touched.
 *   - a guest QR on an unpaid pay-at-entry booking: the server answers
 *     PAYMENT_DUE; the screen says "Collect ₹1,000 for all 2 seats" with
 *     "Paid, let in" and "Not paid", and nobody is checked in;
 *   - "Not paid" closes and sends nothing more;
 *   - "Paid, let in" sends the same code again with entryPaid: true and the
 *     guest is let in with "Already paid ₹1,000 at 20:49";
 *   - the buyer after that is let in normally with the same line.
 * The rule itself (buyer first, guest first, re-scan, refused before
 * payment, two at once, old rows, sales, cancel block) is
 * scripts/door-entry-payment.test.ts.
 */

const EVENT = "evt-b7-pay";
const AT = "2026-12-23T15:19:00.000Z"; // 20:49 IST
const GUEST = "AFG-2345-6789";
const BUYER = "AFA-2345-6789";

test.describe("B7 FIX-1 door: first person in pays for all seats", () => {
  test.use({ storageState: authFile("omkar") });

  test("[B7-FIX1] guest first: Collect for all 2 seats, Not paid, Paid let in, then the buyer", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    const posts: { code: string; entryPaid?: boolean }[] = [];
    let paid = false;
    await page.route(`**/api/events/${EVENT}/owner**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: EVENT, title: "B7 Pay Show" }) })
    );
    await page.route(`**/api/events/${EVENT}/attendees**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 0, checkedIn: 0, attendees: [] }) })
    );
    await page.route(`**/api/events/${EVENT}/checkin`, (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 1, checkedIn: 0, people: 2, checkedInPeople: paid ? 1 : 0, checkInOpen: true }) });
      }
      const body = route.request().postDataJSON() as { code: string; entryPaid?: boolean };
      posts.push(body);
      const payment = { kind: "alreadyPaid", amount: 1000, at: AT };
      if (!paid && !body.entryPaid) {
        return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, reason: "PAYMENT_DUE", amount: 1000, seatCount: 2, attendeeName: "Atul", message: "Collect ₹1,000 for all 2 seats." }) });
      }
      paid = true;
      const res = body.code === GUEST
        ? { ok: true, guest: true, attendeeName: "Atul", hostName: "Omkar", admit: 1, payment, message: "Atul, guest of Omkar. 1 of 2 in.", checkedInAt: AT }
        : { ok: true, attendeeName: "Omkar", seats: { General: 2 }, admit: 1, payment, guests: [], checkedInAt: AT };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(res) });
    });

    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT}/checkin`);
    const input = page.getByPlaceholder("e.g., AFA-7K3M-Q9TX");
    await expect(input).toBeVisible({ timeout: 20_000 });
    const checkIn = page.getByRole("button", { name: "Check In", exact: true });
    const due = page.locator("[data-afa-door-payment-due]");
    const banner = page.locator("[data-afa-checkin-result]");

    // Guest first, unpaid: the door is asked to collect for all seats; nobody is in.
    await input.fill(GUEST);
    await checkIn.click();
    await expect(due).toBeVisible();
    await expect(due.locator("[data-afa-door-collect]")).toHaveText("Collect ₹1,000 for all 2 seats");
    await expect(due).toContainText("Atul");
    await expect(due.locator("[data-afa-door-paid]")).toHaveText("Paid, let in");
    await expect(due.locator("[data-afa-door-not-paid]")).toHaveText("Not paid");
    await expect(banner).toHaveCount(0);
    await page.screenshot({ path: `test-results/b7-fix1-door-due-${vp}.png`, fullPage: false });

    // Not paid: closes, changes nothing.
    await due.locator("[data-afa-door-not-paid]").click();
    await expect(due).toHaveCount(0);
    expect(posts).toEqual([{ code: GUEST }]);

    // Again, then Paid, let in: same code with entryPaid: true.
    await page.waitForTimeout(1600); // the scan cooldown
    await checkIn.click();
    await expect(due).toBeVisible();
    await due.locator("[data-afa-door-paid]").click();
    await expect(due).toHaveCount(0);
    await expect(banner).toHaveAttribute("data-afa-checkin-result", "ok");
    await expect(banner.locator("[data-afa-checkin-payment]")).toHaveText("Already paid ₹1,000 at 20:49");
    expect(posts[posts.length - 1]).toEqual({ code: GUEST, entryPaid: true });
    await page.screenshot({ path: `test-results/b7-fix1-door-paid-${vp}.png`, fullPage: false });

    // The buyer after that: let in normally, no prompt, same paid line.
    await banner.click();
    await expect(banner).toHaveCount(0);
    await page.waitForTimeout(1600);
    await input.fill(BUYER);
    await checkIn.click();
    await expect(banner).toHaveAttribute("data-afa-checkin-result", "ok");
    await expect(due).toHaveCount(0);
    await expect(banner.locator("[data-afa-checkin-payment]")).toHaveText("Already paid ₹1,000 at 20:49");
    expect(posts[posts.length - 1]).toEqual({ code: BUYER });
    await page.screenshot({ path: `test-results/b7-fix1-door-second-${vp}.png`, fullPage: false });
  });
});
