// Batch 3 item 1 (decided 23 Dec 2026) - editing an event after the venue
// owner accepted. Applies to date, start time, end time and venue; every
// other field stays editable always. Pure (no Prisma) so
// scripts/venue-edit-lock.test.ts checks each state and the form and
// PATCH /api/events/[id] read the same rule.
//
//   open            - no venue, request not answered yet, or a booking the
//                     owner (or anyone) cancelled / declined / expired:
//                     as today (a cancelled booking never locks; the
//                     organiser must be able to choose another venue)
//   accepted_unpaid - owner accepted, not paid: allowed after a warning;
//                     the booking goes back to awaiting acceptance
//   paid            - confirmed, paid online, or marked as paid and waiting
//                     for the owner's confirmation: date, times and venue
//                     are locked (form disabled AND 409 on the server)
// A re-sent unchanged value is not a change.

import { venueTurnStage, type VenueTurnBooking } from './venue-turn-state'
import { istDayKey } from './format-date'

export type VenueEditLockState = 'open' | 'accepted_unpaid' | 'paid'

export type VenueEditBooking = VenueTurnBooking & { onlinePaidAt?: Date | string | null }

export const VENUE_PAID_LOCKED = 'VENUE_PAID_LOCKED'
export const VENUE_PAID_LOCKED_MESSAGE = 'Venue is paid. To change date/time, message the owner or cancel the booking.'
export const VENUE_REAPPROVAL_CONFIRM = 'VENUE_REAPPROVAL_CONFIRM'
export const VENUE_REAPPROVAL_WARNING = 'This sends the booking back to the venue owner for approval.'

/** One booking's lock state. */
export function bookingLockState(b: VenueEditBooking): VenueEditLockState {
  const stage = venueTurnStage(b)
  if (stage === 'CONFIRMED' || stage === 'MARKED_PAID') return 'paid'
  if (stage === 'ACCEPTED_UNPAID') return b.onlinePaidAt ? 'paid' : 'accepted_unpaid'
  return 'open'
}

/** The event's lock state: the strongest over its venue bookings. */
export function venueEditLockState(bookings: VenueEditBooking[] | null | undefined): VenueEditLockState {
  let out: VenueEditLockState = 'open'
  for (const b of bookings ?? []) {
    const s = bookingLockState(b)
    if (s === 'paid') return 'paid'
    if (s === 'accepted_unpaid') out = 'accepted_unpaid'
  }
  return out
}

export type ScheduleFields = { date: Date | string; startTime: string; endTime: string; venueId: string | null }
export type ScheduleEdit = { date?: unknown; startTime?: unknown; endTime?: unknown; nextVenueId?: unknown }

/** Which of date / start / end / venue this save really changes (re-sent equal values do not count). */
export function changedScheduleFields(current: ScheduleFields, edit: ScheduleEdit): ('date' | 'startTime' | 'endTime' | 'venue')[] {
  const out: ('date' | 'startTime' | 'endTime' | 'venue')[] = []
  if (edit.date != null && edit.date !== '') {
    const d = new Date(edit.date as string)
    if (!Number.isNaN(d.getTime()) && istDayKey(d) !== istDayKey(current.date)) out.push('date')
  }
  if (typeof edit.startTime === 'string' && edit.startTime && edit.startTime !== current.startTime) out.push('startTime')
  if (typeof edit.endTime === 'string' && edit.endTime && edit.endTime !== current.endTime) out.push('endTime')
  if (typeof edit.nextVenueId === 'string' && edit.nextVenueId && edit.nextVenueId !== current.venueId) out.push('venue')
  return out
}

export type VenueEditDecision =
  | { kind: 'ok' }
  | { kind: 'locked'; status: 409; body: { error: string; code: typeof VENUE_PAID_LOCKED; fields: string[] } }
  | { kind: 'confirm'; fields: string[] }
  | { kind: 'reapprove'; fields: string[] }

/**
 * What the save may do. `confirmed` is the organiser's yes to the warning
 * (sent again with confirmVenueReapproval: true).
 */
export function venueEditDecision(state: VenueEditLockState, fields: string[], confirmed: boolean): VenueEditDecision {
  if (fields.length === 0 || state === 'open') return { kind: 'ok' }
  if (state === 'paid') return { kind: 'locked', status: 409, body: { error: VENUE_PAID_LOCKED_MESSAGE, code: VENUE_PAID_LOCKED, fields } }
  return confirmed ? { kind: 'reapprove', fields } : { kind: 'confirm', fields }
}
