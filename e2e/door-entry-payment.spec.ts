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
 *     guest is let in with "Already paid ₹1,000 at 8:49 pm";
 *   - the buyer after that is let in normally with the same line.
 * The rule itself (buyer first, guest first, re-scan, refused before
 * payment, two at once, old rows, sales, cancel block) is
 * scripts/door-entry-payment.test.ts.
 */

const EVENT = "evt-b7-pay";
const AT = "2026-12-23T15:19:00.000Z"; // 8:49 pm IST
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
    await expect(banner.locator("[data-afa-checkin-payment]")).toHaveText("Already paid ₹1,000 at 8:49 pm");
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
    await expect(banner.locator("[data-afa-checkin-payment]")).toHaveText("Already paid ₹1,000 at 8:49 pm");
    expect(posts[posts.length - 1]).toEqual({ code: BUYER });
    await page.screenshot({ path: `test-results/b7-fix1-door-second-${vp}.png`, fullPage: false });
  });
});

/**
 * Batch 1 item 2 (24 Dec 2026): the door payment box and the scan result box
 * are fixed at the top of the screen (zIndex 1001 / 1000) over the site
 * header (zIndex 100). Reported as "covered by the header": the cause was
 * the payment box's background, --afa-amber-wash at 8% opacity, so the
 * header and page showed through and "Collect ₹600 for all 2 seats" and the
 * name could not be read. Each box must paint an opaque background, and at
 * both sizes the topmost element at the centre of its amount, name and
 * button must belong to the box (elementFromPoint).
 */
test.describe("Batch 1 item 2: door boxes sit above the site header", () => {
  test.use({ storageState: authFile("omkar") });

  test("[B1-DOOR-TOP] payment box and scan result box are topmost at their amount, name and button", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    let paid = false;
    await page.route(`**/api/events/${EVENT}/owner**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: EVENT, title: "B7 Pay Show" }) })
    );
    await page.route(`**/api/events/${EVENT}/attendees**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 0, checkedIn: 0, attendees: [] }) })
    );
    await page.route(`**/api/events/${EVENT}/checkin`, (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 1, checkedIn: 0, people: 2, checkedInPeople: 0, checkInOpen: true }) });
      }
      const body = route.request().postDataJSON() as { code: string; entryPaid?: boolean };
      if (!paid && !body.entryPaid) {
        return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, reason: "PAYMENT_DUE", amount: 600, seatCount: 2, attendeeName: "Atul", message: "Collect ₹600 for all 2 seats." }) });
      }
      paid = true;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, attendeeName: "Omkar", seats: { General: 2 }, admit: 2, payment: { kind: "alreadyPaid", amount: 600, at: AT }, guests: [], checkedInAt: AT }) });
    });

    // Topmost element at the centre of `loc`, and whether it is inside `root`.
    const topAt = async (loc: ReturnType<typeof page.locator>, root: string) => {
      const b = await loc.boundingBox();
      expect(b, `${root}: no box`).not.toBeNull();
      return page.evaluate(([x, y, sel]) => {
        const el = document.elementFromPoint(x as number, y as number);
        const r = document.querySelector(sel as string);
        return { inside: !!el && !!r && r.contains(el), top: el ? el.outerHTML.slice(0, 100) : "nothing" };
      }, [b!.x + b!.width / 2, b!.y + b!.height / 2, root]);
    };

    await gotoDashboard(page, `/dashboard/organiser/events/${EVENT}/checkin`);
    const input = page.getByPlaceholder("e.g., AFA-7K3M-Q9TX");
    await expect(input).toBeVisible({ timeout: 20_000 });
    await input.fill(GUEST);
    await page.getByRole("button", { name: "Check In", exact: true }).click();

    const dueSel = "[data-afa-door-payment-due]";
    const due = page.locator(dueSel);
    await expect(due.locator("[data-afa-door-collect]")).toHaveText("Collect ₹600 for all 2 seats");
    // Focus and screen reader: still an alertdialog the reader announces.
    await expect(due).toHaveAttribute("role", "alertdialog");
    await expect(due).toHaveAttribute("aria-modal", "true");
    for (const [what, loc] of [
      ["amount", due.locator("[data-afa-door-collect]")],
      ["name", due.getByText("Atul", { exact: true })],
      ["Paid, let in", due.locator("[data-afa-door-paid]")],
    ] as const) {
      const t = await topAt(loc, dueSel);
      expect(t.inside, `payment box ${what} at ${vp} is covered by: ${t.top}`).toBe(true);
    }
    const opaque = (sel: string) => page.locator(sel).evaluate((el) => {
      const c = getComputedStyle(el).backgroundColor;
      const m = c.match(/rgba?\(([^)]+)\)/);
      const parts = m ? m[1].split(/[ ,/]+/).filter(Boolean) : [];
      return { color: c, alpha: parts.length === 4 ? Number(parts[3]) : parts.length === 3 ? 1 : 0 };
    });
    const dueBg = await opaque(dueSel);
    expect(dueBg.alpha, `payment box background at ${vp} is see-through: ${dueBg.color}`).toBe(1);
    // and the amount is readable on it (WCAG AA 4.5:1 against the box's own colour)
    const contrast = await due.locator("[data-afa-door-collect]").evaluate((el) => {
      const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const lum = (c: number[]) => {
        const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const box = el.closest("[data-afa-door-payment-due]")!;
      const a = lum(rgb(getComputedStyle(el).color));
      const b = lum(rgb(getComputedStyle(box).backgroundColor));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(contrast, `payment box amount contrast at ${vp}`).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: `test-results/b1-door-due-top-${vp}.png`, fullPage: false });

    // The button is really tappable where it is drawn.
    await due.locator("[data-afa-door-paid]").click({ trial: true });
    await due.locator("[data-afa-door-paid]").click();
    const resSel = "[data-afa-checkin-result]";
    const res = page.locator(resSel);
    await expect(res).toHaveAttribute("data-afa-checkin-result", "ok");
    await expect(res).toHaveAttribute("role", "status");
    for (const [what, loc] of [
      ["admit", res.locator("[data-afa-checkin-admit]")],
      ["name", res.locator("[data-afa-checkin-name]")],
      ["amount", res.locator("[data-afa-checkin-payment]")],
    ] as const) {
      const t = await topAt(loc, resSel);
      expect(t.inside, `scan result box ${what} at ${vp} is covered by: ${t.top}`).toBe(true);
    }
    const resBg = await opaque(resSel);
    expect(resBg.alpha, `scan result box background at ${vp} is see-through: ${resBg.color}`).toBe(1);
    await page.screenshot({ path: `test-results/b1-door-result-top-${vp}.png`, fullPage: false });
  });
});
