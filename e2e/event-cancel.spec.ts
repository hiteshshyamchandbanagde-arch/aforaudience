import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";

/**
 * Night 21 Dec 2026 - BUG-2612-054 (Unpublish guard + Cancel event) and
 * BUG-2612-053 (pay-at-entry cancel sheet).
 *
 * Omkar (organiser) creates a PAY_AT_ENTRY event (approved via DB), Atul
 * (audience) reserves 2 seats.
 *
 * 053: Atul's My Tickets cancel sheet says nothing was paid and shows no
 *      Paid / Refund lines. (origin/qa showed "Paid ₹600 · Refund ₹600".)
 * 054 A: Unpublish is refused with EVENT_HAS_COMMITMENTS and "1 ticket"
 *      (origin/qa hid the event silently). Ships ON.
 * 054 B: with FLAG_CANCEL_EVENT=1 (the night branch's preview only), the
 *      dialog offers "Cancel event instead" -> reason -> the event is
 *      CANCELLED, Atul's ticket reads Cancelled, the event is gone from
 *      discovery and its public page says "Cancelled by the organiser".
 *      With the flag OFF (QA, prod) the dialog names the support address
 *      and the cancel API answers 404 - asserted, not skipped.
 *
 * Writes data: one event + its bookings, all deleted in finally (T6).
 * Persona state (city, profile, roles) is never touched.
 */
test.use({ storageState: authFile("omkar") });

function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

test("[BUG-2612-053/054] pay-at-entry cancel sheet, Unpublish blocked with counts, Cancel event (flag) @needs-db", async ({ page, browser, isMobile }) => {
  test.setTimeout(150_000);
  const vp = isMobile ? 390 : 1440;
  const title = `E2E 054 Cancel event ${vp} ${Date.now()}`;
  let eventId: string | null = null;

  try {
    const future = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
    const create = await page.request.post("/api/events", {
      data: {
        title,
        description: "BUG-2612-054 e2e - an event cancelled by its organiser.",
        type: "OPEN_MIC",
        date: ymd(future),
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
    await withQaDb(async (db) => {
      await db.query(`UPDATE "Event" SET status = 'APPROVED' WHERE id = $1`, [eventId]);
    });

    // --- Atul reserves 2 seats, pay at entry ---
    const atulCtx = await browser.newContext({ storageState: authFile("atul") });
    const atul = await atulCtx.newPage();
    try {
      await useRuleViewport(atul, isMobile);
      const res = await atul.request.post("/api/bookings", { data: { eventId, seats: { General: 2 } } });
      expect(res.status(), await res.text()).toBeLessThan(300);
      const body = await res.json();
      const bookingId = (body.booking?.id ?? body.id) as string;
      expect(bookingId).toBeTruthy();

      // BUG-2612-053 - the server preview claims no payment.
      const preview = await (await atul.request.get(`/api/bookings/${bookingId}`)).json();
      expect(preview.booking.refundPreview).toMatchObject({ tier: "atEntry", paid: 0, refund: 0 });

      // BUG-2612-053 - the cancel sheet says nothing was paid; no Paid/Refund lines.
      await gotoDashboard(atul, "/tickets");
      const card = atul.locator(`[data-afa-ticket-card="${bookingId}"]`);
      await expect(card).toBeVisible();
      await card.getByRole("button", { name: /^Cancel( ticket)?$/ }).first().click();
      const sheet = atul.locator("[data-afa-confirm-dialog]");
      await expect(sheet.locator('[data-afa-cancel-copy="atEntry"]')).toBeVisible();
      await expect(sheet).toContainText("You haven't paid anything — pay at entry was due at the venue. Your 2 seats will be released.");
      await expect(sheet.locator('[data-afa-refund-line="paid"]')).toHaveCount(0);
      await expect(sheet.locator('[data-afa-refund-line="refund"]')).toHaveCount(0);
      await atul.screenshot({ path: `test-results/bug-2612-053-cancel-sheet-${vp}.png` });
      await sheet.locator("[data-afa-confirm-cancel]").click(); // Keep ticket

      // --- BUG-2612-054 A: Unpublish is refused with counts (API) ---
      const unpub = await page.request.patch(`/api/events/${eventId}`, { data: { publish: false } });
      expect(unpub.status()).toBe(409);
      const blocked = await unpub.json();
      expect(blocked.code).toBe("EVENT_HAS_COMMITMENTS");
      expect(blocked.blockers).toMatchObject({ blocked: true, tickets: 1, venueBookings: 0, artists: 0 });
      const flagOn = blocked.cancelEventEnabled === true;
      await withQaDb(async (db) => {
        const { rows } = await db.query<{ status: string }>(`SELECT status FROM "Event" WHERE id = $1`, [eventId]);
        expect(rows[0].status, "still published").toBe("APPROVED");
      });

      // --- 054 A in the UI: the dialog names what is attached ---
      await useRuleViewport(page, isMobile);
      await gotoDashboard(page, `/dashboard/organiser/events/${eventId}`);
      await page.getByRole("button", { name: "Unpublish" }).click();
      const dialog = page.locator("[data-afa-confirm-dialog]");
      await expect(dialog.locator("[data-afa-unpublish-blocked]")).toContainText(
        "This event has 1 ticket. Unpublishing would hide it without telling them."
      );
      await page.screenshot({ path: `test-results/bug-2612-054-unpublish-blocked-${vp}.png` });

      if (!flagOn) {
        // Flag OFF (QA / prod): the support address, no Cancel event anywhere.
        await expect(dialog).toContainText("To cancel it, contact us at info@aforaudience.com.");
        await dialog.locator("[data-afa-confirm-ok]").click();
        await expect(page.locator("[data-afa-cancel-event]")).toHaveCount(0);
        expect((await page.request.post(`/api/events/${eventId}/cancel`, { data: { reason: "The venue flooded tonight." } })).status()).toBe(404);
        return;
      }

      // --- 054 B (flag ON): Cancel event instead -> reason -> cancelled ---
      await dialog.locator("[data-afa-confirm-ok]").click(); // Cancel event instead
      const cancelDialog = page.locator("[data-afa-confirm-dialog]");
      await expect(cancelDialog).toContainText(`Cancel ${title}?`);
      // B9-11: the popup counts bookings and seats ("1 booking, 2 seats"), the venue-lost banner's words.
      await expect(cancelDialog.locator("[data-afa-cancel-event-dialog]")).toContainText("1 booking, 2 seats will be cancelled");
      await cancelDialog.locator("input, textarea").first().fill("too short");
      await cancelDialog.locator("[data-afa-confirm-ok]").click();
      // Under 10 characters: asked again, with the error.
      await expect(page.locator("[data-afa-confirm-dialog] [data-afa-cancel-event-dialog] [role=alert]")).toBeVisible();
      await page.locator("[data-afa-confirm-dialog] input, [data-afa-confirm-dialog] textarea").first().fill("The venue flooded and cannot host the show.");
      await page.locator("[data-afa-confirm-dialog] [data-afa-confirm-ok]").click();
      await expect(page.locator("[data-afa-cancel-event]")).toHaveCount(0);
      await page.screenshot({ path: `test-results/bug-2612-054-cancelled-organiser-${vp}.png` });

      await withQaDb(async (db) => {
        const ev = await db.query<{ status: string }>(`SELECT status FROM "Event" WHERE id = $1`, [eventId]);
        expect(ev.rows[0].status).toBe("CANCELLED");
        const bk = await db.query<{ status: string }>(`SELECT status FROM "Booking" WHERE id = $1`, [bookingId]);
        expect(bk.rows[0].status).toBe("CANCELLED");
      });

      // Cancelling twice is a no-op.
      const again = await page.request.post(`/api/events/${eventId}/cancel`, { data: { reason: "The venue flooded and cannot host the show." } });
      expect(await again.json()).toMatchObject({ ok: true, alreadyCancelled: true });

      // Audience: My Tickets shows Cancelled.
      await gotoDashboard(atul, "/tickets");
      await expect(atul.locator(`[data-afa-ticket-card="${bookingId}"]`)).toContainText(/Cancelled/i);

      // Gone from discovery; the public page says so, with no booking.
      const list = await (await atul.request.get("/api/events")).json();
      const ids = (Array.isArray(list) ? list : list.events ?? []).map((e: { id: string }) => e.id);
      expect(ids).not.toContain(eventId);
      await atul.goto(`/events/${eventId}`);
      await expect(atul.locator("[data-afa-event-cancelled]")).toContainText("Cancelled by the organiser");
      await atul.screenshot({ path: `test-results/bug-2612-054-public-cancelled-${vp}.png` });
    } finally {
      await atulCtx.close();
    }
  } finally {
    if (eventId) {
      await withQaDb(async (db) => {
        await db.query(`DELETE FROM "Booking" WHERE "eventId" = $1`, [eventId]);
        await db.query(`DELETE FROM "TicketTier" WHERE "eventId" = $1`, [eventId]);
        await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
      });
    }
  }
});

/**
 * Batch 4 A2 item 4 (25 Dec 2026) - the venue-lost automatic cancel said
 * "Cancelled by the organiser". cancelEvent({ by: 'system' }) now writes
 * Event.autoCancelledAt; the public page then says "Cancelled automatically:
 * no venue was confirmed in time." The same event with autoCancelledAt null
 * (the organiser's cancel) keeps "Cancelled by the organiser".
 * Writes data: one event (no bookings), deleted in finally (T6). The cancel
 * itself is written in the DB like the cron does (status + autoCancelledAt):
 * the cron path is covered by scripts/event-cancellation.test.ts.
 */
test("[B4-A2] automatic cancel: the public page says Cancelled automatically, not by the organiser @needs-db", async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  const vp = isMobile ? 390 : 1440;
  const title = `E2E B4A2 auto cancel ${vp} ${Date.now()}`;
  let eventId: string | null = null;
  try {
    const future = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
    const create = await page.request.post("/api/events", {
      data: { title, description: "Batch 4 A2 e2e - an event cancelled automatically.", type: "OPEN_MIC", date: ymd(future), startTime: "19:00", endTime: "21:00", isFree: true, totalSeats: 20 },
    });
    expect(create.status(), await create.text()).toBeLessThan(300);
    const created = await create.json();
    eventId = (created.event?.id ?? created.id) as string;
    expect(eventId).toBeTruthy();

    await withQaDb((db) => db.query(`UPDATE "Event" SET status = 'CANCELLED', "autoCancelledAt" = NOW() WHERE id = $1`, [eventId]));
    await page.goto(`/events/${eventId}`);
    const banner = page.locator("[data-afa-event-cancelled] [role=status]");
    await expect(banner).toHaveText("Cancelled automatically: no venue was confirmed in time.", { timeout: 20_000 });
    await expect(banner).toHaveAttribute("data-afa-cancelled-by", "auto");

    await withQaDb((db) => db.query(`UPDATE "Event" SET "autoCancelledAt" = NULL WHERE id = $1`, [eventId]));
    await page.goto(`/events/${eventId}`);
    await expect(banner).toHaveText("Cancelled by the organiser", { timeout: 20_000 });
  } finally {
    if (eventId) {
      await withQaDb(async (db) => {
        await db.query(`DELETE FROM "TicketTier" WHERE "eventId" = $1`, [eventId]);
        await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
      });
    }
  }
});
