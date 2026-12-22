// BUG-2612-047 - what a venue booking stores when it is created, so the
// owner card, the organiser card and the push all show the SAME hours,
// rate and total. Before this, only `amount` was stored and each screen
// recomputed the hours itself (an 18:00-21:01 event showed "3.5 hr").
import { storedDurationHours, hourlyTotal } from './venue-billing'

export interface VenueRates {
  rateType?: 'HOURLY' | 'DAILY' | 'FLEXIBLE' | string | null
  hourlyRate?: number | null
  dailyRate?: number | null
  minDurationHours?: number | null
}

export interface VenueHireSnapshot {
  agreedRateType: 'HOURLY' | 'DAILY' | null
  durationHours: number | null
  durationDays: number | null
  snapshotHourlyRate: number | null
  snapshotDailyRate: number | null
}

/**
 * The snapshot columns for a new HOURLY or DAILY booking. FLEXIBLE (or a
 * venue with no rate type) stores nothing here: its deal goes through the
 * offer loop, which sets its own fields on accept.
 */
export function venueHireSnapshot(
  venue: VenueRates,
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  days = 1,
): VenueHireSnapshot {
  if (venue.rateType === 'HOURLY') {
    return {
      agreedRateType: 'HOURLY',
      durationHours: storedDurationHours(String(startTime ?? ''), String(endTime ?? ''), venue.minDurationHours),
      durationDays: null,
      snapshotHourlyRate: venue.hourlyRate ?? null,
      snapshotDailyRate: null,
    }
  }
  if (venue.rateType === 'DAILY') {
    return {
      agreedRateType: 'DAILY',
      durationHours: null,
      durationDays: Math.max(1, days),
      snapshotHourlyRate: null,
      snapshotDailyRate: venue.dailyRate ?? null,
    }
  }
  return { agreedRateType: null, durationHours: null, durationDays: null, snapshotHourlyRate: null, snapshotDailyRate: null }
}

export interface StoredHire {
  status?: string | null
  directPayStatus?: string | null
  amount: number
  agreedRateType?: string | null
  durationHours?: number | null
  snapshotHourlyRate?: number | null
}

/** The hours and rate a booking shows: the stored snapshot, or (old rows with NULLs) a recompute. */
export function hireHoursAndRate(
  booking: StoredHire,
  venue: VenueRates,
  startTime?: string | null,
  endTime?: string | null,
): { hours: number | null; rate: number | null; fromSnapshot: boolean } {
  if (booking.durationHours != null && booking.snapshotHourlyRate != null) {
    return { hours: booking.durationHours, rate: booking.snapshotHourlyRate, fromSnapshot: true }
  }
  const hours = startTime && endTime ? storedDurationHours(startTime, endTime, venue.minDurationHours) : null
  return { hours, rate: venue.hourlyRate ?? null, fromSnapshot: false }
}

/** PENDING with no direct-pay step started: the owner has not accepted yet. */
export function isAwaitingAcceptance(b: StoredHire): boolean {
  return b.status === 'PENDING' && !b.directPayStatus
}

/**
 * Organiser changed the event times. A still-pending hourly request is
 * updated (hours, and the amount when it was the hours x rate suggestion);
 * returns null when nothing should change.
 */
export function pendingHireUpdate(
  booking: StoredHire,
  venue: VenueRates,
  startTime: string,
  endTime: string,
): { durationHours: number; snapshotHourlyRate: number | null; agreedRateType: 'HOURLY'; amount: number } | null {
  if (!isAwaitingAcceptance(booking)) return null
  if ((booking.agreedRateType ?? venue.rateType) !== 'HOURLY') return null
  const hours = storedDurationHours(startTime, endTime, venue.minDurationHours)
  if (hours == null) return null
  const rate = booking.snapshotHourlyRate ?? venue.hourlyRate ?? null
  const old = hireHoursAndRate(booking, venue)
  const wasSuggestion = rate != null && old.hours != null && booking.amount === hourlyTotal(rate, old.hours)
  const amount = wasSuggestion && rate != null ? hourlyTotal(rate, hours) : booking.amount
  if (hours === booking.durationHours && amount === booking.amount && booking.snapshotHourlyRate === rate) return null
  return { durationHours: hours, snapshotHourlyRate: rate, agreedRateType: 'HOURLY', amount }
}

/**
 * Accepted (or confirmed) hourly booking whose stored hours no longer match
 * the event's times: shown to both sides as "Event times changed after
 * acceptance". Old rows with no stored hours never show it.
 */
export function timesChangedAfterAcceptance(
  booking: StoredHire,
  venue: VenueRates,
  startTime?: string | null,
  endTime?: string | null,
): boolean {
  if (isAwaitingAcceptance(booking)) return false
  if (booking.status === 'CANCELLED' || booking.status === 'REFUNDED') return false
  if (booking.durationHours == null || !startTime || !endTime) return false
  if ((booking.agreedRateType ?? venue.rateType) !== 'HOURLY') return false
  const now = storedDurationHours(startTime, endTime, venue.minDurationHours)
  return now != null && now !== booking.durationHours
}
