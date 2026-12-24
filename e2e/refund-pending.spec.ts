import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";

/**
 * R2 fix (22 Dec 2026) - Razorpay OAuth refunds that fail (connected
 * account balance too low) stay owed ("Refund of ₹X pending"), are retried
 * hourly and shown to the organiser. Behind FLAG_RAZORPAY_CONNECT (OFF on
 * previews). State transitions / webhook sums / retry cap / message choice
 * are covered by scripts/refund-owed.test.ts. This spec checks:
 *   - My Tickets cancelled copy: pay-at-entry reads "Cancelled - no amount
 *     was refunded."; a free ticket "Free ticket cancelled, nothing to
 *     refund." (B4 D); sent but not processed "Refund of ₹X in progress."
 *     (B4 D); a refunded booking
 *     reads "₹X refunded"; an owed (FAILED) one reads "Refund of ₹X pending"
 *     (/api/bookings/my answered by page.route - no data written);
 *   - flag OFF: /api/refunds/pending is { count: 0 } and the organiser
 *     dashboard shows no refunds-waiting banner;
 *   - the cancel-event popup is unchanged when nothing was paid online (no
 *     online-refund line), and shows the line when the preview carries
 *     onlineRefunds (flag-ON shape, answered by page.route).
 *
 * Writes data: one DRAFT event (popup test), deleted in finally (T6).
 * Persona state is never touched.
 */

const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const past = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

function cancelled(id: string, over: Record<string, unknown>) {
  return {
    id,
    seats: { General: 1 },
    seatLabels: [],
    tierNames: ["General"],
    totalAmount: 0,
    bookingFeeAmount: 0,
    status: "CANCELLED",
    expiresAt: null,
    createdAt: past,
    cancelledAt: past,
    refundAmount: 0,
    checkedInAt: null,
    paymentMethod: "ONLINE",
    attendance: "RESERVED",
    upiPaidMarkedAt: null,
    ticketCode: null,
    companionTags: [],
    refundInfo: null,
    event: {
      id: `evt-${id}`,
      title: `R2 fix ${id}`,
      date: future,
      startTime: "19:00",
      endTime: "21:00",
      type: "OPEN_MIC",
      posterImage: null,
      organiser: { orgName: "E2E Org" },
      venue: { name: "E2E Venue", city: "Pune" },
    },
    ...over,
  };
}

test.describe("My Tickets refund copy", () => {
  test.use({ storageState: authFile("atul") });

  test("[R2 fix][B4 D] cancelled copy: free ticket, pay-at-entry, refunded, in progress, refund pending", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    const rows = [
      cancelled("free", { totalAmount: 0 }),
      cancelled("entry", { totalAmount: 600, paymentMethod: "PAY_AT_ENTRY" }),
      cancelled("refunded", { totalAmount: 420, status: "REFUNDED", refundAmount: 400 }),
      cancelled("owed", { totalAmount: 420, refundInfo: { refundStatus: "FAILED", refundOwedPaise: 42000, refundedPaise: null } }),
      // B4 D (23 Dec) - sent to Razorpay, not processed yet.
      cancelled("sent", { totalAmount: 520, status: "REFUNDED", refundAmount: 520, refundInfo: { refundStatus: "PENDING", refundOwedPaise: 52000, refundedPaise: null } }),
    ];
    await page.route("**/api/bookings/my**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) })
    );
    await page.route("**/api/companions/mine**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
    );
    await gotoDashboard(page, "/tickets");

    const notes = page.locator("[data-afa-refund-note]");
    await expect(notes).toHaveCount(5, { timeout: 20_000 });
    // B4 D (23 Dec, Hitesh): a free ticket now says so; pay at entry unchanged.
    await expect(page.locator('[data-afa-refund-note="free"]')).toHaveText("Free ticket cancelled, nothing to refund.");
    const none = page.locator('[data-afa-refund-note="none"]');
    await expect(none).toHaveCount(1);
    await expect(none.first()).toHaveText("Cancelled - no amount was refunded.");
    // B4 D: "refunded" only once Razorpay processed it; until then "in progress".
    await expect(page.locator('[data-afa-refund-note="in_progress"]')).toHaveText("Refund of ₹520 in progress.");
    await expect(page.locator('[data-afa-refund-note="refunded"]')).toHaveText("₹400 refunded to your original payment method.");
    await expect(page.locator('[data-afa-refund-note="pending"]')).toHaveText(
      "Refund of ₹420 pending - we'll send it as soon as the organiser's Razorpay account can pay it."
    );
    await page.screenshot({ path: `test-results/r2fix-tickets-refund-notes-${vp}.png`, fullPage: true });
  });
});

test.describe("Organiser refunds", () => {
  test.use({ storageState: authFile("omkar") });

  test("[R2 fix] flag OFF: no pending refunds, no banner on the organiser dashboard", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    const res = await page.request.get("/api/refunds/pending/?scope=organiser");
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ count: 0, paise: 0 });
    await gotoDashboard(page, "/dashboard/organiser");
    await expect(page.locator("main")).toBeVisible();
    await expect(page.locator("[data-afa-refunds-waiting]")).toHaveCount(0);
    await page.screenshot({ path: `test-results/r2fix-organiser-no-banner-${vp}.png` });
  });

  test("[R2 fix] cancel popup: unchanged without online-paid tickets; online-refund line with them @needs-db", async ({ page, isMobile }) => {
    test.setTimeout(120_000);
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    let eventId: string | null = null;
    try {
      const d = new Date(Date.now() + 25 * 24 * 60 * 60 * 1000);
      const p = (n: number) => String(n).padStart(2, "0");
      const create = await page.request.post("/api/events", {
        data: {
          title: `E2E R2 fix popup ${vp} ${Date.now()}`,
          description: "R2 fix e2e - cancel popup online refund line.",
          type: "OPEN_MIC",
          date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
          startTime: "19:00",
          endTime: "21:00",
          isFree: false,
          ticketPrice: 300,
          totalSeats: 20,
          paymentMode: "PAY_AT_ENTRY",
        },
      });
      expect(create.status(), await create.text()).toBeLessThan(300);
      const created = await create.json();
      eventId = (created.event?.id ?? created.id) as string;
      expect(eventId).toBeTruthy();

      // FLAG_CANCEL_EVENT is OFF on previews: switch the button on in the
      // browser only, and answer the cancel preview (GET) ourselves.
      await page.route(`**/api/events/${eventId}/owner**`, async (route) => {
        const real = await route.fetch();
        const body = await real.json();
        await route.fulfill({ response: real, json: { ...body, cancelEventEnabled: true } });
      });
      let preview: Record<string, unknown> = { ok: true, alreadyCancelled: false, counts: { tickets: 0, venueBookings: 0, artists: 0 } };
      await page.route(`**/api/events/${eventId}/cancel**`, (route) => {
        if (route.request().method() !== "GET") return route.abort();
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(preview) });
      });

      await gotoDashboard(page, `/dashboard/organiser/events/${eventId}`);
      const button = page.locator("[data-afa-cancel-event]");
      await expect(button).toBeVisible({ timeout: 20_000 });

      // No online-paid tickets: the popup is exactly as before.
      await button.click();
      const dialog = page.locator("[data-afa-cancel-event-dialog]");
      await expect(dialog).toBeVisible();
      // B9-11 (23 Dec): copy changed on purpose - no "their holders", each line only when it
      // applies (nothing booked here), so the popup ends with the can't-undo line only.
      await expect(dialog).toContainText("This can't be undone.");
      await expect(dialog).not.toContainText("their holders");
      await expect(dialog.locator("[data-afa-cancel-online-refund]")).toHaveCount(0);
      await expect(dialog.locator("[data-afa-cancel-online-venue-refund]")).toHaveCount(0);
      await page.screenshot({ path: `test-results/r2fix-cancel-popup-plain-${vp}.png` });
      await page.getByRole("button", { name: "Keep event" }).click();
      await expect(dialog).toHaveCount(0);

      // Flag-ON preview shape: 2 online tickets (₹840 incl. fee) + a venue booking paid online.
      preview = { ...preview, counts: { tickets: 2, venueBookings: 1, artists: 0 }, onlineRefunds: { tickets: { count: 2, paise: 84000 }, venue: { count: 1, paise: 500000 } } };
      await button.click();
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("[data-afa-cancel-online-refund]")).toHaveText(
        // B9-11: "bookings", never "ticket(s)", and where the money comes from.
        "2 bookings paid online will be refunded in full (₹840, including the AforAudience fee). The money goes back from your Razorpay account."
      );
      await expect(dialog.locator("[data-afa-cancel-online-venue-refund]")).toHaveText(
        "The venue booking paid online will be refunded in full (₹5,000)."
      );
      await page.screenshot({ path: `test-results/r2fix-cancel-popup-online-${vp}.png` });
      await page.getByRole("button", { name: "Keep event" }).click();
    } finally {
      if (eventId) {
        await withQaDb(async (db) => {
          await db.query(`DELETE FROM "TicketTier" WHERE "eventId" = $1`, [eventId]);
          await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
        });
      }
    }
  });
});
