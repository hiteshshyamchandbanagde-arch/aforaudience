// B4 (23 Dec 2026, Hitesh) - a ticket holder may leave with a FULL refund
// (booking fee included) when the venue is lost or the event was moved to
// another venue. This is NOT a "buyer cancels" case (refund-policy.ts
// tiers do not apply): the refund reason is `venue_changed`.
//
//   - Venue lost (isVenueLost): offer open at any time before the show.
//   - Moved to another venue (a confirmed venue booking was cancelled and a
//     different venue is now CONFIRMED, confirmed after the ticket was
//     bought): offer open until 24 h before the show.
//
// No column: derived from VenueBooking rows like isVenueLost.
//
// B4 part 2 (23 Dec, Hitesh) - the DATE, TIME or CITY changed: the same
// offer, reason `schedule_changed`, from Booking.agreedStartAt / agreedCity
// (what the holder agreed to; set at booking, back-filled with the OLD
// values when the organiser changes an older booking's event). See
// scheduleChangeRefundOffer below. Wiring: event edit (confirm + back-fill
// + push) in api/events/[id] and schedule-change.server.ts; venue rebooking
// back-fill in api/venue-bookings; ticket card offer from holderRefundOffer
// in api/bookings/my and api/bookings/[id]; Keep in .../keep-schedule.
// Batch 2 (24 Dec): a venue move to another city asks first and pushes too
// (api/venue-bookings, scheduleRefundGate); the edit page sends the event
// PATCH with nextVenueId first, so one confirm and one push cover both.
import { isVenueLost } from '@/lib/venue-lost'
import { eventStartInstant } from '@/lib/refund-policy'
import { formatDate } from '@/lib/format-date'

export const VENUE_CHANGE_REFUND_REASON = 'venue_changed' as const
export const VENUE_MOVED_OFFER_CUTOFF_MS = 24 * 60 * 60 * 1000
/**
 * Batch 4 C (25 Dec 2026) - a change made this close to the NEW start (or
 * closer) keeps the offer open until the start itself; an earlier change
 * closes it 24 h before the new start. Same for schedule and venue moves.
 */
export const LATE_CHANGE_WINDOW_MS = 48 * 60 * 60 * 1000

/**
 * When the offer closes: the new start when the change came 48 h or less
 * before it, else 24 h before it. No change time known = the 24 h cutoff.
 */
export function offerUntil(eventStart: Date, changedAt: Date | string | null | undefined): Date {
  const start = eventStart.getTime()
  const at = changedAt ? new Date(changedAt).getTime() : NaN
  const late = Number.isFinite(at) && at >= start - LATE_CHANGE_WINDOW_MS
  return new Date(late ? start : start - VENUE_MOVED_OFFER_CUTOFF_MS)
}
export const VENUE_CHANGE_OFFER_CLOSED = "The full refund offer isn't open for this ticket."

export type VenueChangeRow = {
  status: string
  confirmedAt?: Date | string | null
  venueId?: string | null
}

export type VenueChangeOffer = { open: false; kind: null } | { open: true; kind: 'venue_lost' | 'venue_moved' }

const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : NaN)

export function venueChangeRefundOffer(p: {
  bookingStatus: string
  bookingCreatedAt: Date | string
  venueBookings: VenueChangeRow[] | null | undefined
  eventStart: Date
  now: Date
}): VenueChangeOffer {
  const closed = { open: false as const, kind: null }
  if (p.bookingStatus !== 'CONFIRMED') return closed
  const msLeft = p.eventStart.getTime() - p.now.getTime()
  if (msLeft <= 0) return closed
  const rows = p.venueBookings ?? []
  if (isVenueLost(null, rows)) return { open: true, kind: 'venue_lost' }
  const moved = venueMovedRow(rows, p.bookingCreatedAt)
  if (!moved) return closed
  // Batch 4 C: the same window as a schedule change, from when the new venue was confirmed.
  return p.now.getTime() < offerUntil(p.eventStart, moved.confirmedAt).getTime() ? { open: true, kind: 'venue_moved' } : closed
}

/**
 * The new venue a move counts from: a CONFIRMED venue booking confirmed after
 * the ticket (or lineup row) was taken, while a different venue confirmed
 * before it was lost. Batch 4 C2 item 4: moved twice = the one confirmed
 * LAST (it was the first match in row order, so an older move set the window).
 */
export function venueMovedRow(rows: VenueChangeRow[] | null | undefined, bookedAt: Date | string): VenueChangeRow | null {
  const list = rows ?? []
  const bought = t(bookedAt)
  const lost = list.filter((r) => (r.status === 'CANCELLED' || r.status === 'REFUNDED') && r.confirmedAt)
  const matches = list.filter(
    (r) => r.status === 'CONFIRMED' && t(r.confirmedAt) > bought && lost.some((l) => l.venueId !== r.venueId && t(l.confirmedAt) <= bought),
  )
  return matches.reduce<VenueChangeRow | null>((last, r) => (!last || t(r.confirmedAt) > t(last.confirmedAt) ? r : last), null)
}

/** Full refund for a venue change: everything paid online, fee included. Nothing for free / pay at entry. */
export function venueChangeRefundAmount(b: { totalAmount: number; paymentMethod?: string | null }): number {
  if (b.paymentMethod === 'AT_ENTRY') return 0
  return Math.max(0, b.totalAmount)
}

// ---------------------------------------------------------------------------
// B4 part 2 - date, time or city changed
// ---------------------------------------------------------------------------

export const SCHEDULE_CHANGE_REFUND_REASON = 'schedule_changed' as const
/** 409 code: the organiser must confirm a change that opens the refund offer. */
export const SCHEDULE_REFUND_CONFIRM = 'SCHEDULE_REFUND_CONFIRM'
/**
 * A start move of MORE than 45 minutes (either way, date included) opens the
 * offer; 45:00 or less is push only (Batch 4 C, 25 Dec 2026: was 30 with >=).
 * Counted from the start the person agreed to, so small steps add up.
 */
export const SCHEDULE_MOVE_MIN_MS = 45 * 60 * 1000

export type AgreedSchedule = { startAt: Date; city: string | null }

const sameCity = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

/** What an organiser's edit means for holders: offer, push only, or nothing. */
export function scheduleChangeKind(agreed: AgreedSchedule, next: AgreedSchedule): 'offer' | 'push_only' | 'none' {
  const moved = Math.abs(next.startAt.getTime() - agreed.startAt.getTime())
  if (moved > SCHEDULE_MOVE_MIN_MS || !sameCity(agreed.city, next.city)) return 'offer'
  if (moved > 0) return 'push_only'
  return 'none'
}

export type ScheduleChangeOffer = { open: false } | { open: true; kind: 'schedule_changed'; until: Date }

/**
 * Offer open when the event's start moved more than 45 min from what the
 * holder agreed to, or its city changed; CONFIRMED and not checked in; until
 * 24 h before the NEW start, or until the new start when the change itself
 * was made 48 h or less before it (lastChangeAt, Batch 4 C). Null agreed values (an older
 * booking never back-filled) = nothing has changed for it yet.
 */
export function scheduleChangeRefundOffer(p: {
  bookingStatus: string
  checkedInAt: Date | string | null | undefined
  agreedStartAt: Date | string | null | undefined
  agreedCity: string | null | undefined
  eventStart: Date
  eventCity: string | null | undefined
  lastChangeAt: Date | string | null | undefined
  now: Date
}): ScheduleChangeOffer {
  const closed = { open: false as const }
  if (p.bookingStatus !== 'CONFIRMED' || p.checkedInAt || !p.agreedStartAt) return closed
  const kind = scheduleChangeKind({ startAt: new Date(p.agreedStartAt), city: p.agreedCity ?? null }, { startAt: p.eventStart, city: p.eventCity ?? null })
  if (kind !== 'offer') return closed
  const until = offerUntil(p.eventStart, p.lastChangeAt)
  return p.now.getTime() < until.getTime() ? { open: true, kind: 'schedule_changed', until } : closed
}

/** Older booking (null agreed values): the OLD values to store before the change is saved. Null when already set. */
export function agreedScheduleBackfill(
  b: { agreedStartAt: Date | string | null | undefined; agreedCity: string | null | undefined },
  old: AgreedSchedule,
): { agreedStartAt: Date; agreedCity: string | null } | null {
  if (b.agreedStartAt) return null
  return { agreedStartAt: old.startAt, agreedCity: old.city }
}

/** The event's current start and city, as stored on a new booking (and back-filled on change). */
export function agreedScheduleOf(ev: { date: Date | string; startTime: string; venue?: { city?: string | null } | null }): { agreedStartAt: Date; agreedCity: string | null } {
  return { agreedStartAt: eventStartInstant(ev.date, ev.startTime), agreedCity: ev.venue?.city ?? null }
}

/** "30 Jan, 6:00 PM" (India time). */
export function scheduleLabel(d: Date): string {
  return `${formatDate(d, 'short', 'en')}, ${formatDate(d, 'time', 'en').toUpperCase()}`
}

/**
 * One push per holder and guest. With the offer: "... Keep your ticket or
 * get a full refund by {time}." A smaller time move: the move only.
 */
export function scheduleChangePush(p: { eventTitle: string; from: Date; to: Date; fromCity?: string | null; toCity?: string | null; until: Date | null; guest?: boolean; artist?: boolean }): { title: string; body: string; url: string } {
  const cityMoved = !sameCity(p.fromCity, p.toCity) && p.toCity
  // Batch 4 C2 item 3 - a move of 45 minutes or less (no offer, same city):
  // "{title} now starts at 7:30 pm (was 7:00 pm)." Another day adds the date.
  if (!p.until && !cityMoved && p.from.getTime() !== p.to.getTime()) {
    const sameDay = formatDate(p.from, 'short', 'en') === formatDate(p.to, 'short', 'en')
    const at = (d: Date) => `${sameDay ? '' : `${formatDate(d, 'short', 'en')}, `}${formatDate(d, 'time', 'en').toLowerCase()}`
    return { title: `Changed: ${p.eventTitle}`, body: `${p.eventTitle} now starts at ${at(p.to)} (was ${at(p.from)}).`, url: p.artist ? '/dashboard/artist' : '/tickets' }
  }
  const when = p.from.getTime() === p.to.getTime() ? '' : ` from ${scheduleLabel(p.from)} to ${scheduleLabel(p.to)}`
  const where = cityMoved ? ` to ${p.toCity}` : ''
  const head = `${p.eventTitle} moved${when}${where}.`
  const tail = !p.until
    ? ''
    : p.artist
      ? ` Stay, or leave with a full refund by ${scheduleLabel(p.until)}.`
      : p.guest
        ? ' The person who booked can keep the tickets or get a full refund.'
        : ` Keep your ticket or get a full refund by ${scheduleLabel(p.until)}.`
  // Batch 4 C item 4 - artists in the lineup open their own shows page.
  return { title: `Changed: ${p.eventTitle}`, body: `${head}${tail}`, url: p.artist ? '/dashboard/artist' : '/tickets' }
}

/** The organiser's confirm line before saving a change that opens the offer. */
export function scheduleRefundConfirmMessage(count: number, maxAmountRupees: number, formatMoney: (n: number) => string, artists = 0): string {
  // Batch 4 C item 4 - the tickets AND the artists in the lineup, one line.
  const parts = [
    ...(count > 0 || artists === 0 ? [count === 1 ? '1 booking' : `${count} bookings`] : []),
    ...(artists > 0 ? [artists === 1 ? '1 artist' : `${artists} artists`] : []),
  ]
  // Batch 4 C2 item 2 - nothing online can come back: no amount, no Razorpay line.
  return maxAmountRupees > 0
    ? `${parts.join(' and ')} will be offered a full refund (up to ${formatMoney(maxAmountRupees)}, from your Razorpay account).`
    : `${parts.join(' and ')} will be offered a full refund.`
}

export type HolderOffer =
  | { open: false; kind: null }
  | { open: true; kind: 'venue_lost' | 'venue_moved' }
  | { open: true; kind: 'schedule_changed'; until: Date }

/**
 * FIX-1 B (24 Dec 2026) - what to write on the event when a change is
 * saved: Event.scheduleChangedAt only for a change that opens the offer
 * (a move of more than 45 min or another city), never for a push-only move or none.
 */
export function scheduleChangedAtData(kind: 'offer' | 'push_only' | 'none', at: Date): { scheduleChangedAt?: Date } {
  return kind === 'offer' ? { scheduleChangedAt: at } : {}
}

/**
 * The one offer a ticket card shows: a venue change first, else a date /
 * time / city change. `lastChangeAt` = Event.scheduleChangedAt (FIX-1 B:
 * it was updatedAt, so any unrelated save inside the last 24 h reopened a
 * closed offer). Null = never changed late: the normal 24 h cutoff.
 */
export function holderRefundOffer(p: {
  booking: { status: string; createdAt: Date | string; checkedInAt?: Date | string | null; agreedStartAt?: Date | string | null; agreedCity?: string | null }
  event: { date: Date | string; startTime: string; scheduleChangedAt?: Date | string | null; venue?: { city?: string | null } | null }
  venueBookings: VenueChangeRow[] | null | undefined
  now: Date
}): HolderOffer {
  const eventStart = eventStartInstant(p.event.date, p.event.startTime)
  if (p.booking.checkedInAt) return { open: false, kind: null }
  const v = venueChangeRefundOffer({ bookingStatus: p.booking.status, bookingCreatedAt: p.booking.createdAt, venueBookings: p.venueBookings, eventStart, now: p.now })
  if (v.open) return v
  const s = scheduleChangeRefundOffer({
    bookingStatus: p.booking.status,
    checkedInAt: p.booking.checkedInAt,
    agreedStartAt: p.booking.agreedStartAt,
    agreedCity: p.booking.agreedCity,
    eventStart,
    eventCity: p.event.venue?.city ?? null,
    lastChangeAt: p.event.scheduleChangedAt,
    now: p.now,
  })
  return s.open ? s : { open: false, kind: null }
}

/** The refund reason a full-refund tap records. */
export function holderRefundReason(o: HolderOffer): 'venue_changed' | 'schedule_changed' {
  return o.kind === 'schedule_changed' ? SCHEDULE_CHANGE_REFUND_REASON : VENUE_CHANGE_REFUND_REASON
}

/**
 * Batch 2 (24 Dec 2026) - one gate for every save that can open the
 * schedule-change offer (event PATCH, venue moved to another city): the
 * organiser confirms first. Returns the 409 body to send, or null to go on.
 * Call it BEFORE any write.
 */
export function scheduleRefundGate(
  plan: { count: number; maxAmount: number; artists?: number } | null,
  confirmed: unknown,
  formatMoney: (n: number) => string,
): { error: string; code: typeof SCHEDULE_REFUND_CONFIRM; count: number; artists: number; maxAmount: number } | null {
  const artists = plan?.artists ?? 0
  if (!plan || plan.count + artists <= 0 || confirmed === true) return null
  return { error: scheduleRefundConfirmMessage(plan.count, plan.maxAmount, formatMoney, artists), code: SCHEDULE_REFUND_CONFIRM, count: plan.count, artists, maxAmount: plan.maxAmount }
}

/**
 * Batch 2 - the event edit page saves the event first, then the new venue.
 * When the save also moves the venue (nextVenueId differs, not a draft), the
 * venue request sends the one push for both changes, so the PATCH does not.
 */
export function venueMovePending(ev: { status: string; venueId: string | null }, nextVenueId: unknown): nextVenueId is string {
  return typeof nextVenueId === 'string' && nextVenueId !== '' && nextVenueId !== ev.venueId && ev.status !== 'DRAFT'
}

// ---------------------------------------------------------------------------
// Batch 4 C item 2 (25 Dec 2026) - once someone has booked, no earlier start
// ---------------------------------------------------------------------------

/** 409 code: the save would move the start earlier while people are booked. */
export const EARLIER_START_BLOCKED = 'EARLIER_START_BLOCKED' as const
export const EARLIER_START_MESSAGE = "People have already booked, so the show can't start earlier."

/**
 * The 409 body when the new start (date + start time) is earlier than the
 * event's CURRENT start while a CONFIRMED or unexpired PENDING ticket, or an
 * active lineup slot, exists. A re-sent unchanged value or a later start is
 * fine; the end time is never checked. Call it BEFORE any write.
 */
export function earlierStartGate(p: { currentStart: Date; nextStart: Date; booked: boolean }): { error: string; code: typeof EARLIER_START_BLOCKED } | null {
  if (!p.booked) return null
  if (p.nextStart.getTime() >= p.currentStart.getTime()) return null
  return { error: EARLIER_START_MESSAGE, code: EARLIER_START_BLOCKED }
}

// ---------------------------------------------------------------------------
// Batch 4 C item 3 (25 Dec 2026) - artists in the lineup: the same rule
// ---------------------------------------------------------------------------

/**
 * The offer an artist's lineup row gets after a date / time / city / venue
 * change: the SAME function as a ticket (holderRefundOffer), the row read as
 * a booking (active = CONFIRMED, cancelled = closed). Every row, free, fee
 * or buy-in. Null agreed values (never back-filled) = nothing changed yet.
 */
export function lineupRefundOffer(p: {
  performance: { cancelledAt: Date | string | null; createdAt: Date | string; agreedStartAt: Date | string | null; agreedCity: string | null }
  event: { status?: string; date: Date | string; startTime: string; scheduleChangedAt?: Date | string | null; venue?: { city?: string | null } | null }
  venueBookings: VenueChangeRow[] | null | undefined
  now: Date
}): HolderOffer {
  if (p.performance.cancelledAt || p.event.status === 'CANCELLED' || p.event.status === 'COMPLETED') return { open: false, kind: null }
  return holderRefundOffer({
    booking: { status: 'CONFIRMED', createdAt: p.performance.createdAt, checkedInAt: null, agreedStartAt: p.performance.agreedStartAt, agreedCity: p.performance.agreedCity },
    event: p.event,
    venueBookings: p.venueBookings,
    now: p.now,
  })
}

/** When the lineup offer closes, for "until {time}": the schedule deadline, or the start (venue lost) / 24 h before (venue moved). */
export function lineupOfferUntil(o: HolderOffer, eventStart: Date, venueConfirmedAt?: Date | string | null): Date | null {
  if (!o.open) return null
  if (o.kind === 'schedule_changed') return o.until
  if (o.kind === 'venue_lost') return eventStart
  return offerUntil(eventStart, venueConfirmedAt)
}

/**
 * Batch 4 C item 3 - what "Leave" writes on a lineup row while the offer is
 * open. Whoever received money gives everything back, whatever the 7-day
 * rule says, and leaving never counts against the artist:
 *   - confirmed, paid online buy-in: refunded automatically (trigger
 *     schedule_changed), so nothing is due by hand;
 *   - confirmed, any other money (cash / UPI either way, or a fee the
 *     organiser paid online): DUE within 7 days from the one who received it;
 *   - marked as paid, not yet confirmed (PAID_MARKED): DUE too (C2 item 5);
 *   - still waiting for payment: nothing was paid, the step ends CANCELLED;
 *   - an older row without direct pay: a buy-in is marked REFUNDED (as today).
 */
export function lineupLeaveData(
  row: { directPayStatus?: string | null; compensationType?: string | null; feeAmount?: number | null; buyInAmount?: number | null; onlinePaymentId?: string | null },
  now: Date,
): { cancelledAt: Date; cancelledBy: 'ARTIST'; directPayStatus?: 'CANCELLED'; directRefundStatus?: 'DUE' | null; buyInRefundStatus?: 'REFUNDED' } {
  const base = { cancelledAt: now, cancelledBy: 'ARTIST' as const }
  const amount = row.compensationType === 'BUY_IN' ? row.buyInAmount ?? 0 : row.compensationType === 'PAID' ? row.feeAmount ?? 0 : 0
  // Batch 4 C2 item 5 - marked as paid but not yet confirmed (PAID_MARKED):
  // the money may really have been sent, so it is DUE like a confirmed one.
  if (row.directPayStatus === 'CONFIRMED' || row.directPayStatus === 'PAID_MARKED') {
    const autoRefund = !!row.onlinePaymentId && row.compensationType === 'BUY_IN'
    return { ...base, directPayStatus: 'CANCELLED', directRefundStatus: amount > 0 && !autoRefund ? 'DUE' : null }
  }
  if (row.directPayStatus === 'AWAITING_PAYMENT') return { ...base, directPayStatus: 'CANCELLED' }
  if (row.compensationType === 'BUY_IN' && amount > 0) return { ...base, buyInRefundStatus: 'REFUNDED' }
  return base
}

/** To the organiser when an artist leaves inside the change offer. */
export function lineupLeftOrganiserPush(p: { artistName: string; eventTitle: string; amount: number; kind: 'BUY_IN' | 'PAID' | null; autoRefund: boolean; filledFromWaitlist: boolean; formatMoney: (n: number) => string }): { title: string; body: string } {
  const head = `${p.artistName} left ${p.eventTitle} after the change.`
  const money = !p.kind || p.amount <= 0
    ? ''
    : p.kind === 'BUY_IN'
      ? p.autoRefund
        ? ` The ${p.formatMoney(p.amount)} buy-in goes back to them in full from your Razorpay account.`
        : ` Pay the ${p.formatMoney(p.amount)} buy-in back to them in full within 7 days.`
      : ` If you already paid the ${p.formatMoney(p.amount)} fee, they pay it back in full within 7 days.`
  const fill = p.filledFromWaitlist ? ' A spot was filled from the waitlist.' : ''
  return { title: 'Artist left after the change', body: `${head}${money}${fill}` }
}
