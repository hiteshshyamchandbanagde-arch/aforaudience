// R2 fix (22 Dec 2026) - "refund pending" + auto-retry for refunds owed on
// Razorpay OAuth payments (tickets: Payment.refund*; venue: VenueBooking
// .onlineRefund*). Pure rules only (no Prisma, no node:crypto) so the
// tickets page can import the message choice and scripts/refund-owed.test.ts
// can cover every transition.
//
// Why: a refund on a connected account cannot exceed that account's
// available balance (sale minus MDR), so a full refund right after a sale
// fails with 400 "invalid request sent". Rules (Hitesh, 22 Dec):
//   - never silently drop a refund that is owed;
//   - never auto-shrink it to a partial refund;
//   - keep it FAILED, retry hourly from the 15-min cron, stop after 72 tries
//     (about 3 days) and alert an admin.

export type RefundReason = 'event_cancelled' | 'buyer_cancelled' | 'owner_cancelled' | 'venue_lost' | 'venue_changed' | 'schedule_changed' // B4: holder leaves after a venue / date, time or city change

/** Retry no sooner than this after the last try. */
export const REFUND_RETRY_GAP_MS = 60 * 60 * 1000
/** After this many attempts the cron stops and an admin is alerted. */
export const REFUND_MAX_ATTEMPTS = 72

/** Fields written when an attempt fails (Payment names; venue maps them). */
export type RefundFailureData = {
  refundStatus: 'FAILED'
  refundOwedPaise: number
  refundAttempts: number
  refundLastError: string
  refundLastTriedAt: Date
  refundReason: RefundReason
}

export function refundFailureData(p: { owedPaise: number; prevAttempts: number; error: unknown; reason: RefundReason; now: Date }): RefundFailureData {
  return {
    refundStatus: 'FAILED',
    refundOwedPaise: Math.max(0, Math.round(p.owedPaise)),
    refundAttempts: Math.max(0, p.prevAttempts) + 1,
    refundLastError: errorText(p.error),
    refundLastTriedAt: p.now,
    refundReason: p.reason,
  }
}

/** Short, token-free error text for the DB / logs. */
export function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : 'unknown error'
  return msg.replace(/Bearer\s+\S+/gi, 'Bearer ***').slice(0, 500)
}

/** Paise still to refund: owed minus what Razorpay already reported refunded. */
export function refundRemainingPaise(owedPaise: number | null, refundedPaise: number | null): number {
  return Math.max(0, (owedPaise ?? 0) - (refundedPaise ?? 0))
}

export type RetryRow = { refundStatus: string | null; refundOwedPaise: number | null; refundedPaise: number | null; refundAttempts: number; refundLastTriedAt: Date | null }

export type RetryDecision = { retry: true; amountPaise: number } | { retry: false; reason: 'not_failed' | 'nothing_owed' | 'too_soon' | 'cap_reached' }

/** Should the cron retry this FAILED row now, and for how much? */
export function refundRetryDecision(row: RetryRow, now: Date): RetryDecision {
  if (row.refundStatus !== 'FAILED') return { retry: false, reason: 'not_failed' }
  const amountPaise = refundRemainingPaise(row.refundOwedPaise, row.refundedPaise)
  if (amountPaise <= 0) return { retry: false, reason: 'nothing_owed' }
  if (row.refundAttempts >= REFUND_MAX_ATTEMPTS) return { retry: false, reason: 'cap_reached' }
  if (row.refundLastTriedAt && now.getTime() - row.refundLastTriedAt.getTime() < REFUND_RETRY_GAP_MS) return { retry: false, reason: 'too_soon' }
  return { retry: true, amountPaise }
}

/** True exactly when this failure is the one that hits the cap (alert once). */
export function refundCapJustReached(attemptsAfterFailure: number): boolean {
  return attemptsAfterFailure === REFUND_MAX_ATTEMPTS
}

// ---------------------------------------------------------------------------
// Webhook refund.processed (also refunds started outside AFA)
// ---------------------------------------------------------------------------

export type RefundState = { refundStatus: string | null; refundOwedPaise: number | null; refundedPaise: number | null; lastRefundId: string | null }

export type RefundWebhookResult = { changed: false } | { changed: true; refundStatus: string; refundedPaise: number; refundId: string; processed: boolean; owedPaise: number }

/**
 * refund.processed for a payment we know. `paymentAmountRefunded` is the
 * payment entity's amount_refunded (total so far) when Razorpay sends it;
 * otherwise the refund amount is added unless this refund id was already
 * applied. PROCESSED when refunded >= owed. Refunds started on the Razorpay
 * dashboard (nothing owed in AFA) count as owed = refunded.
 */
export function applyRefundProcessed(state: RefundState, refund: { refundId: string; amount: number; paymentAmountRefunded?: number | null }): RefundWebhookResult {
  const current = state.refundedPaise ?? 0
  let total: number
  if (typeof refund.paymentAmountRefunded === 'number' && Number.isFinite(refund.paymentAmountRefunded)) {
    total = Math.max(current, refund.paymentAmountRefunded)
  } else if (refund.refundId === state.lastRefundId) {
    total = current
  } else {
    total = current + Math.max(0, refund.amount)
  }
  if (state.refundStatus === 'PROCESSED' && total === current) return { changed: false }
  if (total === current && refund.refundId === state.lastRefundId) return { changed: false }
  const owed = state.refundOwedPaise && state.refundOwedPaise > 0 ? state.refundOwedPaise : total
  const processed = total >= owed && total > 0
  const status = processed ? 'PROCESSED' : state.refundStatus === 'FAILED' ? 'FAILED' : state.refundStatus ?? 'PENDING'
  return { changed: true, refundStatus: status, refundedPaise: total, refundId: refund.refundId, processed, owedPaise: owed }
}

/** refund.failed after Razorpay accepted it: back to FAILED so the cron retries. */
export function applyRefundFailedWebhook(state: { refundStatus: string | null }): { changed: boolean } {
  return { changed: state.refundStatus !== 'PROCESSED' && state.refundStatus !== 'FAILED' }
}

// ---------------------------------------------------------------------------
// What the buyer / organiser sees
// ---------------------------------------------------------------------------

export type RefundNote =
  | { kind: 'refunded'; amountRupees: number }
  | { kind: 'in_progress'; amountRupees: number }
  | { kind: 'pending'; amountRupees: number }
  | { kind: 'free' }
  | { kind: 'none' }

/**
 * Cancelled ticket / venue booking line (B4 D, 23 Dec):
 *  - Razorpay reported it processed -> "₹X refunded" (only then);
 *  - sent, not yet processed (PENDING) -> "Refund of ₹X in progress";
 *  - owed, waiting for the organiser's balance (FAILED) -> "Refund of ₹X
 *    pending, it will be sent as soon as the organiser's account can pay it";
 *  - a free ticket -> "Free ticket cancelled, nothing to refund.";
 *  - nothing owed (policy ₹0, pay at entry) -> "no amount was refunded".
 * A REFUNDED booking with no Payment refund status (old platform refunds,
 * before refund tracking) stays "refunded".
 */
export function refundNote(p: {
  bookingStatus: string
  refundAmountRupees: number | null
  refundStatus: string | null
  refundOwedPaise: number | null
  refundedPaise: number | null
  totalAmount?: number | null
}): RefundNote {
  if (p.refundStatus === 'PROCESSED') {
    const paise = p.refundedPaise ?? Math.round((p.refundAmountRupees ?? 0) * 100)
    return { kind: 'refunded', amountRupees: paise / 100 }
  }
  if (p.refundStatus === 'FAILED' && (p.refundOwedPaise ?? 0) > 0) {
    return { kind: 'pending', amountRupees: refundRemainingPaise(p.refundOwedPaise, p.refundedPaise) / 100 }
  }
  if (p.refundStatus === 'PENDING') {
    const paise = (p.refundOwedPaise ?? 0) > 0 ? refundRemainingPaise(p.refundOwedPaise, p.refundedPaise) : Math.round((p.refundAmountRupees ?? 0) * 100)
    if (paise > 0) return { kind: 'in_progress', amountRupees: paise / 100 }
  }
  if (p.bookingStatus === 'REFUNDED') return { kind: 'refunded', amountRupees: p.refundAmountRupees ?? 0 }
  if (p.totalAmount === 0) return { kind: 'free' }
  return { kind: 'none' }
}

/** Organiser / owner banner totals over FAILED rows. */
export function pendingRefundSummary(rows: { refundOwedPaise: number | null; refundedPaise: number | null }[]): { count: number; paise: number } {
  let count = 0
  let paise = 0
  for (const r of rows) {
    const left = refundRemainingPaise(r.refundOwedPaise, r.refundedPaise)
    if (left > 0) {
      count++
      paise += left
    }
  }
  return { count, paise }
}
