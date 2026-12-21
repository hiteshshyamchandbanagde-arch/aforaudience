// BUG-2612-028 - what Booking.deliveredAt / deliveryError mean, in one
// place, pure so scripts/ticket-delivery-state.test.ts covers it.
//
// Before: deliverTicket() claimed a booking by setting deliveredAt up
// front, so a booking whose PDF threw still looked "delivered", and the
// You're-going screen said "We've also emailed the ticket" regardless.
// Now:
//   - the claim marks deliveryError = SENDING (deliveredAt stays null);
//   - deliveredAt is set only once Resend accepted the email;
//   - a failure writes its reason to deliveryError (deliveredAt null),
//     which the admin "Delivery failed" filter already expects;
//   - a PDF failure no longer stops the email: it goes without the
//     attachment (QR + My Tickets link) and the note is kept.

/** deliveryError while a delivery attempt owns the booking. */
export const DELIVERY_SENDING = "SENDING"

/**
 * Prisma `where` for the atomic claim: not delivered and no attempt in
 * flight. A previous failure (reason in deliveryError) may be retried.
 * The OR is needed because SQL `<> 'SENDING'` is not true for NULL.
 */
export function deliveryClaimWhere(bookingId: string) {
  return {
    id: bookingId,
    deliveredAt: null,
    OR: [{ deliveryError: null }, { deliveryError: { not: DELIVERY_SENDING } }],
  }
}

/** The row update once the attempt finished. */
export function deliveryResult(outcome: { sent: boolean; pdfError: string | null; sendError?: string | null }, now = new Date()) {
  if (outcome.sent) {
    return {
      deliveredAt: now,
      // Delivered, but say so if it went without the PDF.
      deliveryError: outcome.pdfError ? `Emailed without PDF: ${outcome.pdfError}`.slice(0, 500) : null,
    }
  }
  const reason = outcome.sendError
    ? `Email send failed: ${outcome.sendError}`
    : "Email not sent (no RESEND_API_KEY, or a suppressed test address)"
  return { deliveredAt: null, deliveryError: reason.slice(0, 500) }
}

/**
 * The You're-going screen's email line: claim "emailed" only when the
 * mail really went (deliveredAt set); otherwise "shortly".
 */
export function ticketEmailNoteKey(deliveredAt: Date | string | null | undefined): "emailedTicketNote" | "emailTicketShortlyNote" {
  return deliveredAt ? "emailedTicketNote" : "emailTicketShortlyNote"
}
