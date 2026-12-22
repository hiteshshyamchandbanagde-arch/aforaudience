// R2 / GEN-2612-014 part 2 - client-safe helpers (no node:crypto, no Prisma)
// for the buyer fee, checkout total and the "Online payment (Razorpay)"
// event mode. Re-exported by razorpay-oauth-payments.ts; self-tests in
// scripts/razorpay-oauth-payments.test.ts.

export const DEFAULT_ONLINE_FEE_PAISE = 1000

export type OnlineModeAvailability = { available: true } | { available: false; reason: 'flag_off' | 'not_connected' }

/** "Online payment (Razorpay)" is selectable only with the flag ON and a CONNECTED organiser. */
export function onlineModeAvailability(flagOn: boolean, connectionStatus: string | null | undefined): OnlineModeAvailability {
  if (!flagOn) return { available: false, reason: 'flag_off' }
  if (connectionStatus !== 'CONNECTED') return { available: false, reason: 'not_connected' }
  return { available: true }
}

/** Does this booking take the new OAuth path? Everything else keeps today's behaviour. */
export function usesOAuthCheckout(p: { flagOn: boolean; paymentMode: string | null | undefined; connectionStatus: string | null | undefined; ticketPaise: number }): boolean {
  return p.paymentMode === 'ONLINE' && p.ticketPaise > 0 && onlineModeAvailability(p.flagOn, p.connectionStatus).available
}

/** The per-booking fee in paise: the admin setting, or ₹10 when unset. */
export function onlineFeePaise(settings: { audienceBookingFee?: number | null } | null | undefined): number {
  const v = Math.round(Number(settings?.audienceBookingFee ?? 0))
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_ONLINE_FEE_PAISE
}

export type CheckoutTotal = { ticketsPaise: number; feePaise: number; totalPaise: number }

/** Ticket × seats + one fee per booking. Free (0) tickets never carry a fee. */
export function onlineCheckoutTotal(ticketPaise: number, seats: number, feePaise: number): CheckoutTotal {
  const t = Math.max(0, Math.round(ticketPaise))
  const n = Math.max(0, Math.floor(seats))
  const ticketsPaise = t * n
  const fee = ticketsPaise > 0 ? Math.max(0, Math.round(feePaise)) : 0
  return { ticketsPaise, feePaise: fee, totalPaise: ticketsPaise + fee }
}

export type RazorpayConnectView = { enabled: boolean; status?: string | null } | null

/**
 * Event form picker: state of the Online option. 'needsConnect' = flag ON
 * but the organiser has not connected Razorpay (disabled + Payouts link).
 * Flag OFF (or status unknown) = exactly today's onlineOptionState.
 */
export function pickerOnlineState(
  paidEnabled: boolean,
  current: string,
  rzp: RazorpayConnectView,
): 'selectable' | 'disabled' | 'kept' | 'needsConnect' {
  if (rzp?.enabled && rzp.status === 'CONNECTED') return 'selectable'
  if (paidEnabled) return 'selectable'
  if (rzp?.enabled) return current === 'ONLINE' ? 'kept' : 'needsConnect'
  return current === 'ONLINE' ? 'kept' : 'disabled'
}
