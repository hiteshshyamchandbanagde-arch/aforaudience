// GEN-2612-020 / GEN-2612-021 (21 Dec 2026) - push wording always names
// the person, the event and the amount. Pure (no Prisma, no web-push) so
// scripts/push-messages.test.ts checks every builder without a DB.
import type { PushPayload } from './push-types'

/** "₹1,23,456" - whole rupees with Indian digit grouping. */
export function inr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`
}

/** "1 seat" / "2 seats". */
export function seatsLabel(n: number): string {
  return `${n} ${n === 1 ? 'seat' : 'seats'}`
}

/** The booker's name as the organiser should read it. */
export function personName(user: { displayName?: string | null; name?: string | null } | null | undefined): string {
  return user?.displayName?.trim() || user?.name?.trim() || 'Someone'
}

/** "(₹198 at entry)" / "(₹198 paid)" / "(free)". */
export function amountNote(totalAmount: number, paymentMethod: string | null | undefined): string {
  if (!(totalAmount > 0)) return '(free)'
  return paymentMethod === 'AT_ENTRY' ? `(${inr(totalAmount)} at entry)` : `(${inr(totalAmount)} paid)`
}

export interface BookingFacts {
  name: string
  seats: number
  eventTitle: string
  totalAmount: number
  paymentMethod: string | null | undefined
}

/** "Atul booked 2 seats for Radhe Open Mic Jan (₹198 at entry)". */
export function bookingSentence(b: BookingFacts): string {
  const title = b.eventTitle.trim() || 'your event'
  return `${b.name} booked ${seatsLabel(b.seats)} for ${title} ${amountNote(b.totalAmount, b.paymentMethod)}`
}

export type SalesMilestone = 'first' | 'half' | 'soldOut'

/** Organiser sales milestone push: the milestone plus who booked what, for how much. */
export function buildSalesMilestonePush(kind: SalesMilestone, booking: BookingFacts, eventId: string): PushPayload {
  const title = kind === 'soldOut' ? 'Sold out! 🎉' : kind === 'half' ? 'Halfway there' : 'First ticket sold!'
  const tail = kind === 'soldOut' ? ' Every seat is now taken.' : kind === 'half' ? ' Half your seats are sold.' : ''
  return {
    title,
    body: `${bookingSentence(booking)}.${tail}`,
    url: `/dashboard/organiser/events/${eventId}/sales`,
  }
}

/**
 * GEN-2612-021 - organiser push when an audience member cancels:
 * "Atul cancelled 2 seats for Radhe Open Mic Jan (Sat, 10 Jan). 38 seats left."
 * seatsLeft null = the event has no capacity set, so no count is given.
 */
export function buildBookingCancelledPush(input: {
  name: string
  seats: number
  eventTitle: string
  dateLabel: string
  seatsLeft: number | null
  eventId: string
}): PushPayload {
  const title = input.eventTitle.trim() || 'your event'
  const when = input.dateLabel.trim() ? ` (${input.dateLabel.trim()})` : ''
  const left = input.seatsLeft === null ? '' : ` ${seatsLabel(input.seatsLeft)} left.`
  return {
    title: 'Booking cancelled',
    body: `${input.name} cancelled ${seatsLabel(input.seats)} for ${title}${when}.${left}`,
    url: `/dashboard/organiser/events/${input.eventId}/sales`,
  }
}
