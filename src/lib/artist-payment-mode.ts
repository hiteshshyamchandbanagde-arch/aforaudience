// B5 (23 Dec 2026) - "How will artists pay the buy-in?" (Event.artistPaymentMode).
// Pure rules only; scripts/artist-payment-mode.test.ts covers them.
//
//   ONLINE   - the artist sees only the online payment (recommended; the
//              default when the organiser has Razorpay connected).
//   AT_VENUE - no online button; the server refuses an artist payment
//              order; "Pay ₹X to the organiser at the venue."; the slot is
//              confirmed on approval, no 48 h expiry.
//   EITHER   - both; cash/UPI under "Other ways to pay".
//   null     - an older event: behaves as today.
// Only meaningful for a Buy-in. Never changes how the audience pays.

export const ARTIST_PAYMENT_MODES = ['ONLINE', 'AT_VENUE', 'EITHER'] as const
export type ArtistPaymentMode = (typeof ARTIST_PAYMENT_MODES)[number]

/** A stored/posted value as a mode, or null (unknown / older event). */
export function parseArtistPaymentMode(v: unknown): ArtistPaymentMode | null {
  return typeof v === 'string' && (ARTIST_PAYMENT_MODES as readonly string[]).includes(v) ? (v as ArtistPaymentMode) : null
}

/** The picker's starting choice for a new Buy-in event. */
export function defaultArtistPaymentMode(organiserConnected: boolean): ArtistPaymentMode {
  return organiserConnected ? 'ONLINE' : 'AT_VENUE'
}

/**
 * The value to save for an event: null unless it is a Buy-in; ONLINE is
 * refused without a Razorpay connection (the option is disabled in the UI).
 */
export function resolveArtistPaymentMode(p: {
  compensationType: string | null | undefined
  requested: unknown
  organiserConnected: boolean
}): { ok: true; value: ArtistPaymentMode | null } | { ok: false; error: string } {
  if (p.compensationType !== 'BUY_IN') return { ok: true, value: null }
  const mode = parseArtistPaymentMode(p.requested)
  if (mode === null) return { ok: true, value: null }
  if (mode === 'ONLINE' && !p.organiserConnected) {
    return { ok: false, error: 'Connect Razorpay before choosing Online for the buy-in.' }
  }
  return { ok: true, value: mode }
}

/** Does the artist see the online "Pay buy-in" button? null = as today. */
export function artistMayPayOnline(mode: string | null | undefined): boolean {
  return parseArtistPaymentMode(mode) !== 'AT_VENUE'
}

/** Does the artist see the direct (cash/UPI, mark as paid) way? null = as today. */
export function artistMayPayDirect(mode: string | null | undefined): boolean {
  return parseArtistPaymentMode(mode) !== 'ONLINE'
}

/** Under EITHER the direct way sits under "Other ways to pay". */
export function directUnderOtherWays(mode: string | null | undefined): boolean {
  return parseArtistPaymentMode(mode) === 'EITHER'
}

/**
 * Lineup-row fields for an AT_VENUE Buy-in at approval: confirmed straight
 * away (no direct-pay step, no 48 h expiry); paid to the organiser at the
 * venue. Null = use the normal direct-pay/online path.
 */
export function atVenueApprovalData(
  mode: string | null | undefined,
  compensationType: string | null | undefined,
): { paymentMethod: 'AT_ENTRY'; directPayStatus: null; expiresAt: null } | null {
  if (compensationType !== 'BUY_IN' || parseArtistPaymentMode(mode) !== 'AT_VENUE') return null
  return { paymentMethod: 'AT_ENTRY', directPayStatus: null, expiresAt: null }
}
