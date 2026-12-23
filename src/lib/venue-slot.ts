// B1 / 23 Dec 2026 - venue slot overlap on REAL start/end instants.
// Pure (no prisma) so it is self-tested in scripts/venue-slot.test.ts.
//
// QA 23 Dec: a CONFIRMED booking on 30 Jan 18:00-21:15 and a new request on
// 30 Jan 18:00-01:30 both had fromDate = toDate = 30 Jan (dates only), so
// the accept check (fromDate < toDate) never saw them overlap. A booking's
// slot now comes from its event's date + startTime/endTime (IST), with an
// end at or before the start meaning "past midnight" (next day). A booking
// without an event keeps its whole IST days.
import { formatINR } from '@/lib/money-display'

const IST_OFFSET_MS = 330 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export type SlotWindow = { start: number; end: number }

export type SlotEvent = { date: Date | string; startTime?: string | null; endTime?: string | null } | null | undefined

export type SlotBooking = { id: string; fromDate: Date | string; toDate: Date | string; event?: SlotEvent }

function istDay(t: Date | string | number): number {
  return Math.floor((new Date(t).getTime() + IST_OFFSET_MS) / DAY_MS)
}

function minutes(hhmm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm ?? ''))
  if (!m) return null
  const h = Number(m[1])
  const mi = Number(m[2])
  if (h > 23 || mi > 59) return null
  return h * 60 + mi
}

/** The booking's slot as [start, end) epoch ms. */
export function bookingWindow(b: { fromDate: Date | string; toDate: Date | string; event?: SlotEvent }): SlotWindow {
  const ev = b.event
  const s = ev ? minutes(ev.startTime) : null
  if (ev && s !== null) {
    const day = istDay(ev.date)
    const start = day * DAY_MS - IST_OFFSET_MS + s * 60_000
    const e = minutes(ev.endTime)
    // No end time: treat the rest of the IST day as taken.
    let end = e === null ? (day + 1) * DAY_MS - IST_OFFSET_MS : day * DAY_MS - IST_OFFSET_MS + e * 60_000
    if (end <= start) end += DAY_MS // past midnight
    return { start, end }
  }
  const from = istDay(b.fromDate)
  const to = Math.max(from, istDay(b.toDate))
  return { start: from * DAY_MS - IST_OFFSET_MS, end: (to + 1) * DAY_MS - IST_OFFSET_MS }
}

/** Two slots overlap iff each starts before the other ends (back-to-back does not). */
export function windowsOverlap(a: SlotWindow, b: SlotWindow): boolean {
  return a.start < b.end && b.start < a.end
}

/** First other booking whose slot overlaps the target's, else null. */
export function findSlotConflict(target: SlotBooking, confirmed: SlotBooking[]): SlotBooking | null {
  const w = bookingWindow(target)
  for (const c of confirmed) {
    if (c.id === target.id) continue
    if (windowsOverlap(w, bookingWindow(c))) return c
  }
  return null
}

/**
 * The DB pre-filter for candidates: CONFIRMED bookings at the venue whose
 * dates are within a day of the target's (a past-midnight slot can reach
 * into the next day). The exact test is findSlotConflict.
 */
export function candidateDateRange(b: { fromDate: Date | string; toDate: Date | string }): { gte: Date; lte: Date } {
  return { gte: new Date(new Date(b.fromDate).getTime() - 2 * DAY_MS), lte: new Date(new Date(b.toDate).getTime() + 2 * DAY_MS) }
}

export const SLOT_TAKEN_MESSAGE = 'This slot is already booked.'

/** Push to the organiser when a capture lands on a slot that was already taken. */
export function slotConflictRefundPush(venueName: string, amountPaise: number): { title: string; body: string } {
  return {
    title: `Venue refund: ${venueName}`,
    body: `The slot was already booked, so your ${formatINR(amountPaise / 100)} payment is being refunded in full.`,
  }
}

/** Booking-card line for a refund in progress / done. */
export function onlineRefundCardLine(b: { onlineRefundStatus: string | null; onlineRefundReason?: string | null; onlineRefundOwedPaise?: number | null }): string | null {
  if (!b.onlineRefundStatus) return null
  const amt = b.onlineRefundOwedPaise ? formatINR(b.onlineRefundOwedPaise / 100) : ''
  const done = b.onlineRefundStatus === 'PROCESSED'
  const head = done ? `Refund of ${amt} done` : `Refund of ${amt} in progress`
  return b.onlineRefundReason === 'slot_conflict' ? `${head} — slot already booked` : head
}

/** A booking whose online payment was refunded (or is being) must not offer any pay step. */
export function refundBlocksPaySteps(b: { onlineRefundStatus: string | null; onlineRefundReason?: string | null }): boolean {
  return Boolean(b.onlineRefundStatus)
}

/**
 * After checkout success the card polls the booking until it reaches its
 * real state: settled once it left the waiting steps, or a refund started.
 */
export function cardSettled(b: { directPayStatus: string | null; onlineRefundStatus?: string | null } | null | undefined): boolean {
  if (!b) return false
  if (b.onlineRefundStatus) return true
  return b.directPayStatus !== 'AWAITING_PAYMENT' && b.directPayStatus !== 'PAID_MARKED'
}

/** Poll every 2 s, up to 30 s (15 tries). */
export const CARD_POLL_MS = 2000
export const CARD_POLL_TRIES = 15
