// B4 C (23 Dec 2026, Hitesh) - pure rule for auto-cancelling an event whose
// confirmed venue was lost and never replaced. Self-tested in
// scripts/venue-lost-auto-cancel.test.ts. The cron pass lives in
// venue-lost-auto-cancel.server.ts (through cancelEvent, the organiser's code).
//
//   - Normal deadline: 7 days before the show.
//   - Venue lost when the show is already less than 7 days away: the
//     organiser gets 48 h from the loss, but never past 24 h before the show.
//   - Reminders to the organiser 3 days and 1 day before the deadline.
//   - Never an event that never had a confirmed venue booking (isVenueLost
//     is false for it).
import { isVenueLost, type VenueLostBooking } from '@/lib/venue-lost'

const H = 60 * 60 * 1000
const D = 24 * H
export const AUTO_CANCEL_DAYS_BEFORE = 7
export const LATE_LOSS_GRACE_MS = 48 * H
export const LATE_LOSS_LAST_MS_BEFORE = 24 * H
export const AUTO_CANCEL_REASON = 'No venue was confirmed in time.'

/** When the event is auto-cancelled if no new venue is confirmed by then. */
export function venueLostAutoCancelAt(eventStart: Date, venueLostAt: Date): Date {
  const normal = eventStart.getTime() - AUTO_CANCEL_DAYS_BEFORE * D
  if (venueLostAt.getTime() <= normal) return new Date(normal)
  return new Date(Math.min(venueLostAt.getTime() + LATE_LOSS_GRACE_MS, eventStart.getTime() - LATE_LOSS_LAST_MS_BEFORE))
}

/** The moment the venue was lost: the latest cancel of a once-confirmed booking. */
export function venueLostAt(rows: (VenueLostBooking & { cancelledAt?: Date | string | null })[]): Date | null {
  const times = rows
    .filter((r) => (r.status === 'CANCELLED' || r.status === 'REFUNDED') && r.confirmedAt && r.cancelledAt)
    .map((r) => new Date(r.cancelledAt as Date | string).getTime())
  return times.length ? new Date(Math.max(...times)) : null
}

export type AutoCancelDecision =
  | { action: 'none' }
  | { action: 'cancel'; at: Date }
  | { action: 'remind'; daysLeft: 3 | 1; at: Date }

/**
 * What the cron does for one event now. `remindersSent` lists the reminders
 * already sent (3 and/or 1) so each goes once.
 */
export function venueLostAutoCancelDecision(p: {
  eventStatus: string
  eventStart: Date
  venueBookings: (VenueLostBooking & { cancelledAt?: Date | string | null })[]
  now: Date
  remindersSent?: number[]
}): AutoCancelDecision {
  if (p.eventStatus === 'CANCELLED' || p.eventStatus === 'COMPLETED') return { action: 'none' }
  if (p.now.getTime() >= p.eventStart.getTime()) return { action: 'none' }
  if (!isVenueLost(null, p.venueBookings)) return { action: 'none' }
  const lostAt = venueLostAt(p.venueBookings)
  if (!lostAt) return { action: 'none' }
  const at = venueLostAutoCancelAt(p.eventStart, lostAt)
  const left = at.getTime() - p.now.getTime()
  if (left <= 0) return { action: 'cancel', at }
  const sent = p.remindersSent ?? []
  if (left <= 1 * D && !sent.includes(1)) return { action: 'remind', daysLeft: 1, at }
  if (left <= 3 * D && left > 1 * D && !sent.includes(3)) return { action: 'remind', daysLeft: 3, at }
  return { action: 'none' }
}

/** The cron (vercel.json) runs every 15 minutes. */
export const CRON_INTERVAL_MS = 15 * 60 * 1000

/**
 * Which reminders (3 / 1 days before the deadline) went out already, without
 * a column: one did when the PREVIOUS run (now - interval) was already in
 * its window and after the venue was lost. A missed cron run can skip a
 * reminder; it never sends one twice.
 */
export function remindersSentBefore(p: { at: Date; lostAt: Date; now: Date; intervalMs?: number }): number[] {
  const prev = p.now.getTime() - (p.intervalMs ?? CRON_INTERVAL_MS)
  if (prev < p.lostAt.getTime()) return []
  const left = p.at.getTime() - prev
  return [3, 1].filter((n) => left <= n * D)
}

/** Reminder push to the organiser, 3 days and 1 day before the auto-cancel. */
export function autoCancelReminderPush(p: { eventId: string; eventTitle: string; daysLeft: number; atLabel: string }) {
  const when = p.daysLeft === 1 ? '1 day' : `${p.daysLeft} days`
  return {
    title: `Confirm a venue for ${p.eventTitle}`,
    body: `No venue is confirmed for ${p.eventTitle}. If none is confirmed in ${when} (by ${p.atLabel}), the event will be cancelled automatically and every ticket refunded in full.`,
    url: `/dashboard/organiser/events/${p.eventId}`,
  }
}
