// R4 / GEN-2612-025 (22 Dec 2026) - artist payments "Pay online" into the
// RECEIVING side's own connected Razorpay account (OAuth, R1/R3). Pure rules
// only (no prisma, no node:crypto) so they are self-tested in
// scripts/artist-online-pay.test.ts; the DB side is artist-online-pay.server.ts.
//
// THE RULES MODULE. Every default below is chat's proposal, Hitesh confirms
// on 23 Dec - change it here, the routes and UI only read these functions.
//
// The payment row is the lineup row (Performance): it exists once the
// organiser APPROVES the application and carries the agreed terms
// (compensationType + feeAmount / buyInAmount, D3) and the direct-pay step.
//
//   BUY_IN - artist pays organiser: "Pay buy-in online ₹X" for the ARTIST,
//            only when the ORGANISER is connected (checkout on their account).
//   PAID   - organiser pays artist: "Pay artist online ₹X" for the ORGANISER,
//            only when the ARTIST is connected (checkout on their account).
//   FREE   - nothing to pay.
// Shown only with FLAG_RAZORPAY_CONNECT ON and the slot waiting for payment
// (AWAITING_PAYMENT, not expired, not cancelled); today's direct option stays.
// Amount = the stored agreed amount on the row (never recomputed), in paise.
// No AforAudience fee (like venue hire): no transfers on the order.
import { formatINR } from '@/lib/money-display'

/** Razorpay's minimum order is ₹1 (100 paise). */
export const MIN_ORDER_PAISE = 100

/**
 * DECIDED (23 Dec B2-B): an artist who withdraws from a slot whose buy-in
 * was paid online gets it back in full when they withdraw at least this many
 * IST calendar days before the event; under that, no refund. The cash/UPI
 * direct-pay term stays DIRECT_PAY_FULL_REFUND_MIN_DAYS (15) and its wording.
 */
// One 7-day refund rule (24 Dec 2026): reads src/lib/refund-rule.ts.
export { REFUND_FULL_MIN_DAYS as ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS } from './refund-rule'
import { REFUND_FULL_MIN_DAYS as ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS, dayKeyToDate, lastFullRefundDay, payerGetsFullRefund, refundOutcome, type RefundOutcome } from './refund-rule'

/** DEFAULT (confirm): no AforAudience fee on artist payments. */
export const ARTIST_PAYMENT_PLATFORM_FEE_PAISE = 0

export type Party = 'ORGANISER' | 'ARTIST'

export type PayeeConnection = { status: string; razorpayAccountId: string; publicToken: string | null } | null

export type ArtistTerms = {
  compensationType: string | null | undefined
  feeAmount?: number | null
  buyInAmount?: number | null
}

export type ArtistOnlineState = ArtistTerms & {
  directPayStatus: string | null | undefined
  expiresAt?: Date | string | null
  cancelledAt?: Date | string | null
  onlinePaidAt?: Date | string | null
  /** 23 Dec B2-A2 - the event's status: a CANCELLED event takes no payment. */
  eventStatus?: string | null
  /** B8 - online money (paise) this row carries from an earlier paid row of the same artist + show. */
  carriedPaise?: number | null
}

/** Who pays whom (from the stored terms). Null for FREE / no positive amount. */
export function artistPayDirection(t: ArtistTerms): { kind: 'BUY_IN' | 'PAID'; payer: Party; payee: Party; amount: number } | null {
  if (t.compensationType === 'PAID' && typeof t.feeAmount === 'number' && Number.isFinite(t.feeAmount) && t.feeAmount > 0) {
    return { kind: 'PAID', payer: 'ORGANISER', payee: 'ARTIST', amount: t.feeAmount }
  }
  if (t.compensationType === 'BUY_IN' && typeof t.buyInAmount === 'number' && Number.isFinite(t.buyInAmount) && t.buyInAmount > 0) {
    return { kind: 'BUY_IN', payer: 'ARTIST', payee: 'ORGANISER', amount: t.buyInAmount }
  }
  return null
}

/** The stored agreed amount (rupees) as integer paise; 0 when nothing is owed. */
export function artistAmountPaise(t: ArtistTerms): number {
  const d = artistPayDirection(t)
  return d ? Math.round(d.amount * 100) : 0
}

/** Whose connection the checkout uses: always the payee's. */
export function payeeSide(t: ArtistTerms): Party | null {
  return artistPayDirection(t)?.payee ?? null
}

export type ArtistPayDecision =
  | { ok: true; amountPaise: number; kind: 'BUY_IN' | 'PAID'; payer: Party; payee: Party }
  | { ok: false; reason: 'flag_off' | 'no_terms' | 'not_payer' | 'not_connected' | 'cancelled' | 'already_paid' | 'not_awaiting' | 'expired' | 'bad_amount' }

/**
 * May `actor` pay this lineup row online right now? Flag × terms × who is
 * asking × payee connection × row state. Order of checks = order of reasons.
 * `actor` omitted = "would the payer see the button" (list pages).
 */
export function artistPayOnlineDecision(p: {
  flagOn: boolean
  row: ArtistOnlineState
  payeeConnection: PayeeConnection
  actor?: Party
  now?: number
}): ArtistPayDecision {
  if (!p.flagOn) return { ok: false, reason: 'flag_off' }
  const dir = artistPayDirection(p.row)
  if (!dir) return { ok: false, reason: 'no_terms' }
  if (p.actor && p.actor !== dir.payer) return { ok: false, reason: 'not_payer' }
  const c = p.payeeConnection
  if (!c || c.status !== 'CONNECTED' || !c.publicToken || !c.razorpayAccountId) return { ok: false, reason: 'not_connected' }
  if (p.row.cancelledAt || p.row.eventStatus === 'CANCELLED') return { ok: false, reason: 'cancelled' }
  if (p.row.onlinePaidAt) return { ok: false, reason: 'already_paid' }
  if (p.row.directPayStatus !== 'AWAITING_PAYMENT') return { ok: false, reason: 'not_awaiting' }
  const now = p.now ?? Date.now()
  if (p.row.expiresAt && now > new Date(p.row.expiresAt).getTime()) return { ok: false, reason: 'expired' }
  // B8 - a carried credit: the artist pays only the difference.
  const amountPaise = Math.max(0, artistAmountPaise(p.row) - Math.max(0, p.row.carriedPaise ?? 0))
  if (amountPaise < MIN_ORDER_PAISE) return { ok: false, reason: 'bad_amount' }
  return { ok: true, amountPaise, kind: dir.kind, payer: dir.payer, payee: dir.payee }
}

/** The side the caller pays as: the payer when they are on that side, else the other side they are on. */
export function callerSide(payer: Party, isArtist: boolean, isOrganiser: boolean): Party | null {
  if (payer === 'ARTIST' && isArtist) return 'ARTIST'
  if (payer === 'ORGANISER' && isOrganiser) return 'ORGANISER'
  if (isArtist) return 'ARTIST'
  if (isOrganiser) return 'ORGANISER'
  return null
}

export type ArtistOrderBody = { amount: number; currency: 'INR'; receipt: string; notes: Record<string, string> }

/** Order body on the payee's account. No transfers: no AforAudience fee. */
export function buildArtistOrderBody(p: { performanceId: string; amountPaise: number; kind: 'BUY_IN' | 'PAID'; eventId?: string | null }): ArtistOrderBody {
  return {
    amount: p.amountPaise,
    currency: 'INR',
    receipt: `pf_${p.performanceId}`.slice(0, 40),
    notes: {
      kind: p.kind === 'BUY_IN' ? 'artist_buy_in' : 'artist_fee',
      performanceId: p.performanceId,
      ...(p.eventId ? { eventId: p.eventId.slice(0, 40) } : {}),
    },
  }
}

/**
 * The lineup row a partner-webhook event is about (notes.performanceId on
 * the payment, or on the refund / its payment), else null - null means "not
 * an artist payment", so the venue / ticket paths handle it as before.
 */
export function performanceIdFromWebhook(evt: any): string | null {
  const pick = (n: any) => (n && typeof n.performanceId === 'string' && n.performanceId ? n.performanceId : null)
  const pay = evt?.payload?.payment?.entity
  const ref = evt?.payload?.refund?.entity
  return pick(pay?.notes) ?? pick(ref?.notes) ?? null
}

/**
 * A webhook belongs to this row only when the account matches the stored
 * payee account (when both known) and the order matches (when the event
 * carries one); refunds must match the stored payment.
 */
export function artistWebhookMatches(
  action: { accountId: string | null; orderId?: string | null; paymentId?: string | null; kind: string },
  row: { onlineAccountId: string | null; onlineOrderId: string | null; onlinePaymentId?: string | null },
): boolean {
  if (!row.onlineOrderId) return false
  if (action.accountId && row.onlineAccountId && action.accountId !== row.onlineAccountId) return false
  if (action.orderId && action.orderId !== row.onlineOrderId) return false
  if ((action.kind === 'refunded' || action.kind === 'refund_failed') && row.onlinePaymentId && action.paymentId && action.paymentId !== row.onlinePaymentId) return false
  return true
}

export type CaptureOutcome = 'confirm' | 'already' | 'refund' | 'mismatch'

/**
 * What a verified capture does to the row:
 *  - amount differs from the order -> 'mismatch' (left for a human)
 *  - same payment again -> 'already' (replay; no-op)
 *  - waiting (AWAITING_PAYMENT / PAID_MARKED) and not cancelled -> 'confirm'
 *  - cancelled / expired / confirmed another way -> 'refund' (give it back)
 */
export function artistCaptureOutcome(
  row: { directPayStatus: string | null; cancelledAt?: Date | string | null; onlinePaymentId?: string | null; onlineAmountPaise?: number | null; eventStatus?: string | null },
  capture: { paymentId: string; amount: number },
): CaptureOutcome {
  if (row.onlineAmountPaise != null && capture.amount !== row.onlineAmountPaise) return 'mismatch'
  if (row.onlinePaymentId && row.onlinePaymentId === capture.paymentId) return 'already'
  if (!row.cancelledAt && row.eventStatus !== 'CANCELLED' && (row.directPayStatus === 'AWAITING_PAYMENT' || row.directPayStatus === 'PAID_MARKED')) return 'confirm'
  return 'refund'
}

// Batch 4 C (25 Dec 2026): 'schedule_changed' = the artist left inside the
// offer after the organiser moved the date, time or city. Everything back
// to the one who paid, whatever the 7-day rule says.
export type ArtistRefundTrigger = 'event_cancelled' | 'artist_withdrew' | 'organiser_cancelled' | 'captured_after_cancel' | 'slot_conflict' | 'schedule_changed'

export type ArtistRefundDecision =
  | { refund: true; amountPaise: number }
  | { refund: false; reason: 'not_paid_online' | 'already_refunding' | 'inside_window' | 'fee_repay_due' | 'fee_no_refund' | 'artist_withdrew_earlier' }

/**
 * One 7-day rule (owner, 24 Dec 2026) for a lineup row, by who paid:
 *   BUY_IN (artist paid):  artist withdraws -> rule (payer); organiser
 *                          cancels slot or event -> full (receiver)
 *   PAID   (organiser paid): artist withdraws -> full (receiver);
 *                          organiser cancels slot or event -> rule (payer)
 * The automatic venue-lost cancel counts as the organiser cancelling.
 */
export function artistCancelOutcome(p: {
  kind: 'BUY_IN' | 'PAID'
  cancelledBy: 'ARTIST' | 'ORGANISER'
  eventDate: Date | string | number | null | undefined
  now?: Date | string | number
}): RefundOutcome {
  const payer: Party = p.kind === 'BUY_IN' ? 'ARTIST' : 'ORGANISER'
  if (p.cancelledBy !== payer) return 'FULL'
  if (p.eventDate == null || p.eventDate === '') return 'NONE'
  return refundOutcome({ cancelledBySide: 'PAYER', showDate: p.eventDate, now: p.now ?? Date.now() })
}

/**
 * Refund decision table (one 7-day rule, 24 Dec 2026):
 *   money landed on a slot that no longer wants it  -> full refund (both kinds)
 *   BUY_IN  organiser cancels slot / event          -> full refund to the artist
 *   BUY_IN  artist withdraws 7+ India days before    -> full refund; under 7 none
 *   PAID    never refunded automatically: the artist repays by hand. The
 *           reason says whether it is DUE (artist withdrew, or the organiser
 *           cancelled 7+ days before) or not owed by the rule (under 7).
 * Not paid online -> nothing (direct-pay refund line as today). A refund
 * already PENDING / FAILED / PROCESSED -> nothing (idempotent; the R2-fix
 * cron retries FAILED ones).
 */
export function artistRefundDecision(p: {
  row: ArtistTerms & { onlinePaymentId: string | null; onlineAmountPaise: number | null; onlineRefundStatus: string | null; cancelledBy?: string | null }
  trigger: ArtistRefundTrigger
  eventDate?: Date | string | number | null
  now?: Date | string | number
}): ArtistRefundDecision {
  const r = p.row
  if (!r.onlinePaymentId || !r.onlineAmountPaise || r.onlineAmountPaise <= 0) return { refund: false, reason: 'not_paid_online' }
  if (r.onlineRefundStatus) return { refund: false, reason: 'already_refunding' }
  const full = { refund: true as const, amountPaise: r.onlineAmountPaise }
  if (p.trigger === 'captured_after_cancel' || p.trigger === 'slot_conflict') return full
  const kind = artistPayDirection(r)?.kind
  // Batch 4 C - left inside the schedule-change offer: a buy-in comes back in
  // full; a fee the organiser paid goes back by hand (the artist repays it
  // within 7 days), never refunded automatically.
  if (p.trigger === 'schedule_changed') return kind === 'BUY_IN' ? full : { refund: false, reason: 'fee_repay_due' }
  // 23 Dec B2-A6 - the artist already withdrew (and got the withdraw
  // outcome, e.g. none under 7 days): a later event cancel never changes it.
  if (p.trigger === 'event_cancelled' && r.cancelledBy === 'ARTIST') {
    if (kind !== 'BUY_IN') return { refund: false, reason: 'fee_repay_due' }
    return { refund: false, reason: 'artist_withdrew_earlier' }
  }
  const cancelledBy = p.trigger === 'artist_withdrew' ? 'ARTIST' : 'ORGANISER'
  const outcome = artistCancelOutcome({ kind: kind === 'BUY_IN' ? 'BUY_IN' : 'PAID', cancelledBy, eventDate: p.eventDate, now: p.now })
  if (kind !== 'BUY_IN') return { refund: false, reason: outcome === 'FULL' ? 'fee_repay_due' : 'fee_no_refund' }
  return outcome === 'FULL' ? full : { refund: false, reason: 'inside_window' }
}


/**
 * 23 Dec B2-B - THE online buy-in withdraw rule, used by the refund decision
 * above AND by every text the artist / organiser sees (card, popup, pushes):
 * withdrawing ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS+ IST calendar days before
 * the show = full refund, else none. `deadline` = the last IST day a
 * withdrawal still gets the full refund (noon IST, for display).
 */
export function artistWithdrawRefundTerms(
  eventDate: Date | string | number | null | undefined,
  now: Date | string | number = Date.now(),
): { full: true; deadline: Date } | { full: false } {
  if (eventDate == null || eventDate === '') return { full: false }
  // One 7-day rule (src/lib/refund-rule.ts): India calendar days.
  if (!payerGetsFullRefund(eventDate, now)) return { full: false }
  return { full: true, deadline: dayKeyToDate(lastFullRefundDay(eventDate)) }
}

/**
 * 23 Dec B2-B - to the organiser when an artist withdraws from a buy-in
 * paid online: names the artist, one title for both outcomes, and says
 * whether the money goes back from her Razorpay account or stays with her.
 */
export function artistWithdrewOrganiserPush(artistName: string, eventTitle: string, amount: number, refunded: boolean, filledFromWaitlist = false): PushCopy {
  const money = refunded
    ? `The ${formatINR(amount)} buy-in goes back to them in full from your Razorpay account (withdrew ${ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS}+ days before the show).`
    : `The ${formatINR(amount)} buy-in stays with you (withdrew less than ${ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS} days before the show).`
  return {
    title: `${artistName} withdrew`,
    body: `${filledFromWaitlist ? 'A spot was filled from the waitlist. ' : ''}${artistName} withdrew from "${eventTitle}". ${money}`,
  }
}

/** A row paid online (captured and recorded). */
export function isArtistPaidOnline(r: { onlinePaidAt?: Date | string | null; onlinePaymentId?: string | null }): boolean {
  return Boolean(r.onlinePaidAt && r.onlinePaymentId)
}

type PushCopy = { title: string; body: string }

/** To the payer after a verified capture. */
export function paidOnlinePayerPush(kind: 'BUY_IN' | 'PAID', eventTitle: string, amount: number): PushCopy {
  return kind === 'BUY_IN'
    ? { title: 'Buy-in paid', body: `You paid the ${formatINR(amount)} buy-in online for "${eventTitle}". Your slot is confirmed.` }
    : { title: 'Artist paid', body: `You paid the artist ${formatINR(amount)} online for "${eventTitle}".` }
}

/** To the payee after a verified capture. */
export function paidOnlinePayeePush(kind: 'BUY_IN' | 'PAID', payerName: string, eventTitle: string, amount: number): PushCopy {
  return kind === 'BUY_IN'
    ? { title: 'Buy-in received online', body: `${payerName} paid the ${formatINR(amount)} buy-in online for "${eventTitle}". The slot is confirmed.` }
    : { title: 'You were paid online', body: `${payerName} paid you ${formatINR(amount)} online for "${eventTitle}".` }
}

/** Refund started (to both sides). */
export function artistRefundPush(eventTitle: string, amountPaise: number): PushCopy {
  return { title: 'Refund started', body: `${formatINR(amountPaise / 100)} paid online for "${eventTitle}" is being refunded in full.` }
}
