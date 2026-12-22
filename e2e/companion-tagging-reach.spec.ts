import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-029 + GEN-2612-016 - Companion Tagging reachable without
 * online checkout, and the honest You're-going copy.
 *
 * Omkar creates a PAY_AT_ENTRY event (approved via DB); Atul reserves 3
 * seats (CONFIRMED, AT_ENTRY). The You're-going screen (the confirmed
 * state of /checkout/[bookingId], the same ContributionMoment the
 * seats page shows) reads "You're in – 3 seats", "You're the first to
 * book for {event}.", "17 seats left — bring more friends.", has a
 * Share button and the "Who's coming with you?" tag step. Atul consents,
 * tags a throwaway companion this spec creates (and deletes), and My
 * Tickets then shows "Going with <companion>".
 *
 * S2 (22 Dec) - the companion used to be Hrithik, a QA persona whose push
 * subscription can belong to a real tester's phone: every run pushed
 * "You've been tagged ... E2E Tag reach" to a real person. The spec-owned
 * companion has no push subscription, so the tag push goes nowhere
 * (scripts/e2e-push-targets.test.ts guards this).
 *
 * Regression shape: on origin/qa the tag UI exists only on unconfirmed
 * online checkout and the screen says "You're one of 1 people supporting
 * ... helps decide if this show happens", so this fails; on the branch
 * it passes.
 *
 * Writes data: one event + its bookings (CompanionTag rows cascade) and the
 * throwaway companion user, all deleted in finally (T6). Persona saved state is never touched.
 */
test.use({ storageState: authFile("omkar") });

function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

test("[BUG-2612-029] pay-at-entry 3 seats: You're going shows seat copy + tag step, tag a friend, My Tickets shows them @needs-db", async ({ page, browser, isMobile }) => {
  test.setTimeout(120_000);
  const vp = isMobile ? 390 : 1440;
  const title = `E2E Tag reach ${vp} ${Date.now()}`;
  let eventId: string | null = null;
  const stamp = String(Date.now());
  const companion = {
    id: `e2etagcomp${vp}${stamp}`,
    name: `e2e_tag${stamp.slice(-10)}`,
    displayName: `E2E Companion ${stamp.slice(-6)}`,
  };
  let companionCreated = false;

  try {
    // Spec-owned companion: no push subscription, so tagging it pushes to nobody.
    await withQaDb(async (db) => {
      await db.query(
        `INSERT INTO "User" (id, name, "displayName", email, password, role, "isVerified", "onboardedAt", "updatedAt")
         VALUES ($1, $2, $3, $4, 'x-not-a-login', 'AUDIENCE', true, now(), now())`,
        [companion.id, companion.name, companion.displayName, `${companion.name}@example.com`],
      );
    });
    companionCreated = true;

    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const create = await page.request.post("/api/events", {
      data: {
        title,
        description: "BUG-2612-029 e2e - companion tagging without online checkout.",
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

    const atulCtx = await browser.newContext({ storageState: authFile("atul") });
    const atul = await atulCtx.newPage();
    try {
      await useRuleViewport(atul, isMobile);
      const booked = await atul.request.post("/api/bookings", { data: { eventId, seats: { General: 3 } } });
      expect(booked.status(), await booked.text()).toBe(201);
      const body = await booked.json();
      expect(body.booking.status).toBe("CONFIRMED");
      expect(body.booking.paymentMethod).toBe("AT_ENTRY");
      const bookingId = body.booking.id as string;

      // --- You're going (GEN-2612-016 copy) ---
      await atul.goto(`/checkout/${bookingId}`);
      await expect(atul.locator("[data-afa-going-headline]:visible")).toHaveText("You're in – 3 seats");
      const line = atul.locator("[data-afa-contribution-line]:visible");
      await expect(line).toContainText(`You're the first to book for ${title}.`);
      await expect(line).toContainText("17 seats left — bring more friends.");
      await expect(line).not.toContainText("helps decide");
      await expect(atul.locator("[data-afa-going-share]:visible")).toBeVisible();

      // --- Tag step (BUG-2612-029) ---
      const tagStep = atul.locator("[data-afa-going-tag]:visible");
      await expect(tagStep).toBeVisible();
      await expect(tagStep).toContainText("Who's coming with you?");
      await expect(tagStep.locator("[data-afa-going-tag-skip]")).toBeVisible();
      await atul.screenshot({ path: `test-results/bug-2612-029-going-${vp}.png`, fullPage: false });

      await tagStep.getByRole("checkbox").check();
      await tagStep.getByRole("textbox").fill(companion.name);
      const companionRow = tagStep.getByRole("button", { name: new RegExp(companion.displayName) }).first();
      await expect(companionRow).toBeVisible({ timeout: 10_000 });
      await companionRow.click();
      await expect(tagStep).toContainText(companion.displayName);

      const tags = await withQaDb(async (db) => {
        const { rows } = await db.query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM "CompanionTag" WHERE "bookingId" = $1`, [bookingId]);
        return Number(rows[0].n);
      });
      expect(tags).toBe(1);

      // --- My Tickets shows the tagged name; one slot left -> Tag friends still offered ---
      await gotoDashboard(atul, "/tickets");
      await expect(atul.getByText(new RegExp(`Going with\\s+${companion.displayName}`)).first()).toBeVisible();
      await expect(atul.locator("[data-afa-tag-friends-open]").first()).toBeVisible();
      await atul.screenshot({ path: `test-results/bug-2612-029-tickets-${vp}.png`, fullPage: false });
    } finally {
      await atulCtx.close();
    }
  } finally {
    if (eventId) {
      await withQaDb(async (db) => {
        await db.query(`DELETE FROM "CompanionTag" WHERE "bookingId" IN (SELECT id FROM "Booking" WHERE "eventId" = $1)`, [eventId]);
        await db.query(`DELETE FROM "Booking" WHERE "eventId" = $1`, [eventId]);
        await db.query(`DELETE FROM "TicketTier" WHERE "eventId" = $1`, [eventId]);
        await db.query(`DELETE FROM "Event" WHERE id = $1`, [eventId]);
      });
    }
    if (companionCreated) {
      await withQaDb(async (db) => {
        await db.query(`DELETE FROM "CompanionTag" WHERE "taggedUserId" = $1`, [companion.id]);
        await db.query(`DELETE FROM "User" WHERE id = $1`, [companion.id]);
      });
    }
  }
});
