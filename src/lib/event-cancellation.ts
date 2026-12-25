// BUG-2612-054 (night 21 Dec 2026) - Unpublish guard + organiser "Cancel event".
//
// Pure helpers only (no prisma), so the rules are self-tested in
// scripts/event-cancellation.test.ts and the API routes just load rows,
// call these and write what they return.
//
// A. Unpublish used to be one tap that hid a sold event: audience tickets,
//    a paid venue booking and approved artists stayed in place and nobody
//    was told. unpublishBlockers() lists what an Unpublish would strand;
//    the API refuses with EVENT_HAS_COMMITMENTS when any count is > 0.
// B. planEventCancellation() is the one-transaction plan for "Cancel event"
//    (behind FLAG_CANCEL_EVENT): which rows change and who is told.
import { payerGetsFullRefund } from './refund-rule'
import { carryRefundTargets } from '@/lib/buyin-carry'

import { bookingPeople } from './checkin-counts'

export const EVENT_HAS_COMMITMENTS = 'EVENT_HAS_COMMITMENTS'
export const ONLINE_PAID_BOOKINGS = 'ONLINE_PAID_BOOKINGS'
export const SUPPORT_EMAIL = 'info@aforaudience.com'
export const CANCEL_REASON_MIN = 10
export const CANCEL_REASON_MAX = 300

export type BookingRow = {
  id: string
  userId: string
  status: string
  paymentMethod?: string | null
  totalAmount: number
  expiresAt?: Date | string | null
  /** B9-11 - the booking's seat map (people on it, bookingPeople()). */
  seats?: unknown
}

export type VenueBookingRow = {
  id: string
  status: string
  directPayStatus?: string | null
  paidMarkedAt?: Date | string | null
  confirmedAt?: Date | string | null
  amount: number
  /** The booked date (one 7-day rule: the organiser cancelling is the payer). */
  fromDate?: Date | string | null
  /** The venue owner's User id (who gets told). */
  ownerUserId?: string | null
  venueName?: string | null
}

export type ApplicationRow = {
  id: string
  status: string
  /** The artist's User id (who gets told). */
  artistUserId?: string | null
}

/** An audience booking that still holds seats: CONFIRMED, or PENDING and not yet expired. */
export function isActiveBooking(b: BookingRow, now: Date = new Date()): boolean {
  if (b.status === 'CONFIRMED') return true
  if (b.status !== 'PENDING') return false
  return !b.expiresAt || new Date(b.expiresAt).getTime() > now.getTime()
}

/** A venue booking that is neither cancelled/declined nor an expired/cancelled direct payment. */
export function isActiveVenueBooking(vb: VenueBookingRow): boolean {
  if (vb.status !== 'PENDING' && vb.status !== 'CONFIRMED') return false
  return vb.directPayStatus !== 'EXPIRED' && vb.directPayStatus !== 'CANCELLED'
}

/** Money the organiser marked paid (or the owner confirmed) on a direct-pay venue booking. */
export function venueMoneyPaid(vb: VenueBookingRow): boolean {
  return vb.directPayStatus === 'PAID_MARKED' || vb.directPayStatus === 'CONFIRMED' || vb.paidMarkedAt != null
}

/** A ticket bought through AFA's online checkout (real money AFA would have to refund). */
export function isOnlinePaid(b: BookingRow): boolean {
  return b.paymentMethod === 'ONLINE' && b.totalAmount > 0
}

export type UnpublishBlockers = {
  blocked: boolean
  tickets: number
  venueBookings: number
  venueConfirmed: boolean
  artists: number
}

export function unpublishBlockers(
  event: { bookings: BookingRow[]; venueBookings: VenueBookingRow[]; applications: ApplicationRow[] },
  now: Date = new Date(),
): UnpublishBlockers {
  const tickets = event.bookings.filter((b) => isActiveBooking(b, now)).length
  const activeVenue = event.venueBookings.filter(isActiveVenueBooking)
  const artists = event.applications.filter((a) => a.status === 'APPROVED').length
  return {
    blocked: tickets > 0 || activeVenue.length > 0 || artists > 0,
    tickets,
    venueBookings: activeVenue.length,
    venueConfirmed: activeVenue.some((vb) => vb.status === 'CONFIRMED'),
    artists,
  }
}

/** Artist application states a cancellation frees (moved to REJECTED - no schema change). */
export const CANCELLABLE_APPLICATION_STATUSES = ['APPROVED', 'PENDING', 'WAITLISTED'] as const

export type CancellationNotice =
  /** B9-10 - `refund` (rupees) is what goes back online in full; absent = nothing paid online. */
  | { kind: 'audience'; userId: string; bookingId: string; refund?: number }
  | { kind: 'venueOwner'; userId: string; venueBookingId: string; refundDue: number; venueName: string | null; noRefund?: boolean }
  | { kind: 'artist'; userId: string; applicationId: string }

export type VenueBookingCancelUpdate = {
  id: string
  /**
   * One 7-day rule (24 Dec 2026): the organiser paid, so cancelling the
   * event = the payer cancelling. 'DUE' at 7+ India days before the booked
   * date; under 7 null (no refund, `noRefund` true). Not paid: null.
   */
  directRefundStatus: 'DUE' | null
  /** Paid, but no refund by the rule (under 7 days). */
  noRefund?: boolean
  refundDue: number
}

export type CancellationPlan =
  | { ok: true; noop: true }
  | { ok: false; code: typeof ONLINE_PAID_BOOKINGS; onlinePaid: number }
  | {
      ok: true
      noop: false
      bookingIds: string[]
      venueBookings: VenueBookingCancelUpdate[]
      applicationIds: string[]
      notices: CancellationNotice[]
      counts: { tickets: number; seats: number; venueBookings: number; artists: number; refundDue: number }
    }

export function planEventCancellation(
  event: { status: string },
  bookings: BookingRow[],
  venueBookings: VenueBookingRow[],
  applications: ApplicationRow[],
  // R2 / GEN-2612-014 - oauthRefundableIds: online bookings paid into the
  // organiser's connected Razorpay account; those are refunded in full
  // (organiser's token) and no longer block the cancellation.
  // B9-11 - lineupArtists: distinct artists still in the lineup. The popup
  // counts only them (a withdrawn artist's application is still told, not counted).
  opts: { now?: Date; onlineRefundAvailable?: boolean; oauthRefundableIds?: ReadonlySet<string>; lineupArtists?: number } = {},
): CancellationPlan {
  // Idempotent: cancelling an already-cancelled event changes nothing.
  if (event.status === 'CANCELLED') return { ok: true, noop: true }
  const now = opts.now ?? new Date()
  const activeBookings = bookings.filter((b) => isActiveBooking(b, now))
  // Paid online bookings are OFF today; this is defensive. Without a
  // working refund path, refuse rather than cancel paid tickets silently.
  const onlinePaid = activeBookings.filter((b) => isOnlinePaid(b) && !opts.oauthRefundableIds?.has(b.id)).length
  if (onlinePaid > 0 && !opts.onlineRefundAvailable) {
    return { ok: false, code: ONLINE_PAID_BOOKINGS, onlinePaid }
  }
  const activeVenue = venueBookings.filter(isActiveVenueBooking)
  const venueUpdates: VenueBookingCancelUpdate[] = activeVenue.map((vb) => {
    const paid = venueMoneyPaid(vb)
    // No date on the row (older callers): the stricter old reading, DUE.
    const due = paid && (vb.fromDate == null || payerGetsFullRefund(vb.fromDate, now))
    return { id: vb.id, directRefundStatus: due ? 'DUE' : null, refundDue: due ? vb.amount : 0, ...(paid && !due ? { noRefund: true } : {}) }
  })
  const apps = applications.filter((a) => (CANCELLABLE_APPLICATION_STATUSES as readonly string[]).includes(a.status))

  const notices: CancellationNotice[] = []
  const toldAudience = new Set<string>()
  for (const b of activeBookings) {
    // One notice per person, however many bookings they hold.
    if (toldAudience.has(b.userId)) continue
    toldAudience.add(b.userId)
    notices.push({ kind: 'audience', userId: b.userId, bookingId: b.id })
  }
  for (const vb of activeVenue) {
    const u = venueUpdates.find((x) => x.id === vb.id)!
    if (vb.ownerUserId) notices.push({ kind: 'venueOwner', userId: vb.ownerUserId, venueBookingId: vb.id, refundDue: u.refundDue, venueName: vb.venueName ?? null, ...(u.noRefund ? { noRefund: true } : {}) })
  }
  for (const a of apps) {
    if (a.artistUserId) notices.push({ kind: 'artist', userId: a.artistUserId, applicationId: a.id })
  }

  return {
    ok: true,
    noop: false,
    bookingIds: activeBookings.map((b) => b.id),
    venueBookings: venueUpdates,
    applicationIds: apps.map((a) => a.id),
    notices,
    counts: {
      tickets: activeBookings.length,
      seats: activeBookings.reduce((n, b) => n + bookingPeople(b.seats), 0),
      venueBookings: venueUpdates.length,
      artists: opts.lineupArtists ?? apps.length,
      refundDue: venueUpdates.reduce((n, u) => n + u.refundDue, 0),
    },
  }
}

/** Reason is required: 10-300 characters after trimming. */
export function parseCancelReason(v: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const s = typeof v === 'string' ? v.trim() : ''
  if (s.length < CANCEL_REASON_MIN) return { ok: false, error: `Please give a reason of at least ${CANCEL_REASON_MIN} characters.` }
  if (s.length > CANCEL_REASON_MAX) return { ok: false, error: `The reason can be at most ${CANCEL_REASON_MAX} characters.` }
  return { ok: true, value: s }
}

// ---- Notices (push + email copy). English, like the other server pushes. ----

export type CancellationMessage = { title: string; body: string; url: string }

/**
 * The words each party gets. `dateLabel` is the event day already formatted
 * (India time); `refundDue` is the venue money the owner has to return.
 */
export function cancellationMessage(
  notice: CancellationNotice,
  ev: { id: string; title: string; dateLabel: string; reason: string },
  formatMoney: (n: number) => string,
  // B4 C (23 Dec) - 'system' = auto-cancel (no venue confirmed in time): the
  // text must never say that the organiser or a host cancelled.
  by: 'organiser' | 'system' = 'organiser',
): CancellationMessage {
  // B9-10 (23 Dec) - a push is cut off after a line or two, and the free-text
  // reason can be long ("Reason: Bro it..."), so the money and what happens
  // come FIRST and the reason always goes LAST.
  const head = by === 'system'
    ? `${ev.title} on ${ev.dateLabel} was cancelled automatically.`
    : `${ev.title} on ${ev.dateLabel} was cancelled by the organiser.`
  const reason = `Reason: ${ev.reason}`
  if (notice.kind === 'audience') {
    const money = notice.refund && notice.refund > 0 ? `${formatMoney(notice.refund)} will be refunded in full. ` : ''
    return { title: `Cancelled: ${ev.title}`, body: `${money}${head} Your seats are released. ${reason}`, url: '/tickets' }
  }
  if (notice.kind === 'venueOwner') {
    // One 7-day rule (24 Dec 2026) - paid but cancelled under 7 days: said plainly.
    const refund = notice.refundDue > 0
      ? `A full refund of ${formatMoney(notice.refundDue)} is due to the organiser for the venue. `
      : notice.noRefund
        ? 'No refund is due: the organiser cancelled less than 7 days before the date. '
        : ''
    return { title: `Venue booking cancelled: ${ev.title}`, body: `${refund}${head} Your venue booking for it is cancelled. ${reason}`, url: '/dashboard/venue/bookings' }
  }
  return { title: `Show cancelled: ${ev.title}`, body: `${head} Your slot is released. ${reason}`, url: '/dashboard/artist' }
}

// ---- 23 Dec B2-A: the event's lineup rows (Performance) are cancelled too. ----
// Before this, Cancel event only rejected applications and left Performance
// rows active, so a cancelled event still showed artists "CONFIRMED" or
// "Pay buy-in online". Now every still-active row is cancelled by the
// ORGANISER in the same transaction.

export type PerformanceCancelRow = {
  id: string
  cancelledAt?: Date | string | null
  cancelledBy?: string | null
  directPayStatus?: string | null
  compensationType?: string | null
  buyInAmount?: number | null
  onlinePaymentId?: string | null
  onlineAmountPaise?: number | null
  onlineRefundStatus?: string | null
  /** B8 - the cancelled row whose online buy-in this row uses (chain). */
  buyInCarriedFromId?: string | null
  onlineRefundOwedPaise?: number | null
  paidMarkedAt?: Date | string | null
}

export type PerformanceCancelUpdate = {
  id: string
  /** Set only where the row had a direct-pay step. */
  directPayStatus: 'CANCELLED' | null
  /**
   * Cash / UPI, one 7-day rule: a buy-in the artist paid -> 'DUE' (the
   * organiser, the receiver, cancels). An artist fee the organiser paid ->
   * 'DUE' at 7+ India days (the artist repays), under 7 null.
   */
  directRefundStatus: 'DUE' | null
}

export type PerformanceCancelPlan = {
  updates: PerformanceCancelUpdate[]
  /** Rows paid online, not yet refunding: refunded in full after the commit. */
  onlineRefundIds: string[]
  /** Popup line: artist buy-ins refunded online (count + paise). */
  buyInRefunds: { count: number; paise: number }
}

/**
 * Which lineup rows a Cancel event changes. Only rows still ACTIVE at cancel
 * time (cancelledAt null): an artist who withdrew earlier keeps their own
 * outcome (e.g. withdrew under 7 days = no refund) and is never refunded
 * later because the event was cancelled.
 */
export function planPerformanceCancellations(rows: PerformanceCancelRow[], when: { eventDate?: Date | string | null; now?: Date } = {}): PerformanceCancelPlan {
  const active = rows.filter((p) => !p.cancelledAt)
  const chainRows = rows.map((r) => ({ ...r, buyInCarriedFromId: r.buyInCarriedFromId ?? null, onlinePaymentId: r.onlinePaymentId ?? null, onlineAmountPaise: r.onlineAmountPaise ?? null, onlineRefundStatus: r.onlineRefundStatus ?? null }))
  const byId = new Map(rows.map((r) => [r.id, r]))
  const updates: PerformanceCancelUpdate[] = active.map((p) => {
    // B8 - a row confirmed by a carried online credit (nothing marked paid
    // on it) is not a cash/UPI payment: the online refund covers it.
    const coveredByCarry = !!p.buyInCarriedFromId && !p.paidMarkedAt
    const paidStep = !p.onlinePaymentId && !coveredByCarry && (p.directPayStatus === 'CONFIRMED' || p.directPayStatus === 'PAID_MARKED')
    const buyInDue = paidStep && p.compensationType === 'BUY_IN'
    const feeDue = paidStep && p.compensationType === 'PAID' && when.eventDate != null && payerGetsFullRefund(when.eventDate, when.now ?? new Date())
    return { id: p.id, directPayStatus: p.directPayStatus ? 'CANCELLED' : null, directRefundStatus: buyInDue || feeDue ? 'DUE' : null }
  })
  const ownsMoney = (p: PerformanceCancelRow) => !!p.onlinePaymentId && !p.onlineRefundStatus && (p.onlineAmountPaise ?? 0) > 0
  // B8 rule 5 - an active row that carries an earlier payment refunds that
  // payment too (each to its own Razorpay payment, once).
  const carried = new Map(active.map((p) => [p.id, carryRefundTargets(chainRows, p.id)]))
  const online = active.filter((p) => ownsMoney(p) || (carried.get(p.id)?.length ?? 0) > 0)
  const buyIns = online.filter((p) => p.compensationType === 'BUY_IN')
  const paiseOf = (p: PerformanceCancelRow) =>
    (ownsMoney(p) ? p.onlineAmountPaise ?? 0 : 0) + (carried.get(p.id) ?? []).reduce((n, id) => n + (byId.get(id)?.onlineAmountPaise ?? 0), 0)
  return {
    updates,
    onlineRefundIds: online.map((p) => p.id),
    buyInRefunds: { count: buyIns.length, paise: buyIns.reduce((n, p) => n + paiseOf(p), 0) },
  }
}

// --- Batch 4 A2 item 4 (25 Dec 2026): automatic cancel wording ---
// The cron's venue-lost cancel went through the organiser's path, so every
// screen said "Cancelled by the organiser". cancelEvent({ by: 'system' })
// now writes Event.autoCancelledAt = the same `now` it writes on the rows'
// cancelledAt; the organiser's cancel leaves it null. No backfill.

/** The Event update for the cancel flip. */
export function autoCancelData(by: 'organiser' | 'system', now: Date): { status: 'CANCELLED'; autoCancelledAt?: Date } {
  return by === 'system' ? { status: 'CANCELLED', autoCancelledAt: now } : { status: 'CANCELLED' }
}

/** Public event page: the show itself was cancelled automatically. */
export function eventAutoCancelled(ev: { status?: string | null; autoCancelledAt?: Date | string | null }): boolean {
  return ev.status === 'CANCELLED' && !!ev.autoCancelledAt
}

/**
 * A booking card (venue / artist): the row was cancelled BY the automatic
 * event cancel - stored as ORGANISER, at exactly the event's autoCancelledAt.
 * A booking the organiser cancelled earlier keeps its own line.
 */
export function rowCancelledAutomatically(
  row: { cancelledBy?: string | null; cancelledAt?: Date | string | null },
  eventAutoCancelledAt: Date | string | null | undefined,
): boolean {
  if (row.cancelledBy !== 'ORGANISER' || !row.cancelledAt || !eventAutoCancelledAt) return false
  return new Date(row.cancelledAt).getTime() === new Date(eventAutoCancelledAt).getTime()
}

export const AUTO_CANCELLED_LINE_EN = 'Cancelled automatically: no venue was confirmed in time.'
