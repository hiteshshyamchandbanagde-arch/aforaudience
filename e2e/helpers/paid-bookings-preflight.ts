/**
 * QA pre-flight for the "Paid bookings" switch (PlatformSettings.paidBookingsEnabled).
 *
 * Decision 1 Dec 2026 (Hitesh): QA mirrors prod, so Paid bookings stays OFF
 * on QA and the suite runs on pay-at-entry and free events. The specs are
 * written for that state; with Paid ON, the pay-at-entry fixtures still work
 * but paid-only expectations (no "Select tickets" on an online-paid event,
 * direct-pay Buy-in slots) no longer hold and the run would go red in
 * places that have nothing to do with the change under test.
 *
 * global-setup.ts reads GET /api/platform-settings/paid-bookings (the same
 * read-only hint the organiser form uses) and stops the run with the one
 * message built here. Pure: no network, no database, so
 * scripts/e2e-preflight.test.ts can test it. Never writes the switch;
 * turning it off again is Hitesh's call.
 */

const FIX = "Turn it off in Admin → Settings → Paid bookings, then re-run.";

/**
 * The pre-flight message for a GET /api/platform-settings/paid-bookings body,
 * or null when Paid bookings is OFF. Only an explicit `false` counts as OFF:
 * a body the suite cannot read is not trusted.
 */
export function paidBookingsPreflightMessage(body: unknown): string | null {
  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  if (rec.paidBookingsEnabled === false) return null;
  if (rec.paidBookingsEnabled === true) {
    return `QA pre-flight: Paid bookings is ON on QA. The suite expects it OFF (QA mirrors prod, decision 1 Dec 2026). ${FIX}`;
  }
  return "QA pre-flight: could not tell whether Paid bookings is ON or OFF on QA (no paidBookingsEnabled true/false in the answer). No tests were run.";
}
