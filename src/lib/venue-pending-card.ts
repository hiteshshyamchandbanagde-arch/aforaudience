// BUG-2612-019 - what a venue owner's pending booking card says, so the
// one thing they must act on carries everything needed to decide:
//   "27 Dec 2026 · 20:00–23:00 · 3 hr × ₹2,500 = ₹7,500"
// plus a warning when the event sells more seats than the venue holds,
// and which button goes first when the owner has no UPI ID.
import { formatHours } from './venue-billing'
import { formatINR } from './money-display'
import { hireHoursAndRate } from './venue-hire-snapshot'
import { formatTimeRange } from './format-date'

export interface PendingCardInput {
  /** The booking date, already formatted for display (e.g. "27 Dec 2026"). */
  date: string
  /** Event start/end, 24-hour "HH:MM"; missing when the booking has no event. */
  startTime?: string | null
  endTime?: string | null
  rateType?: 'HOURLY' | 'DAILY' | 'FLEXIBLE' | string | null
  hourlyRate?: number | null
  dailyRate?: number | null
  /** The booking's recorded amount, in rupees. */
  amount: number
  /** Days hired, for DAILY bookings (fromDate..toDate inclusive). Default 1. */
  days?: number
  /** Venue minimum hours, as the server bills it. */
  minDurationHours?: number | null
  /** BUG-2612-047 - the booking's stored snapshot; wins over a recompute when set. */
  durationHours?: number | null
  snapshotHourlyRate?: number | null
}

export interface PendingCardUnits {
  hr: string
  day: string
  days: string
}

const EN_UNITS: PendingCardUnits = { hr: 'hr', day: 'day', days: 'days' }

/** "8:00 pm – 11:00 pm" (am/pm, one clock style), or null when either time is missing. */
export function timeRange(startTime?: string | null, endTime?: string | null): string | null {
  if (!startTime || !endTime) return null
  return formatTimeRange(startTime, endTime)
}

/**
 * The rate maths alone: "3 hr × ₹2,500 = ₹7,500" (HOURLY),
 * "2 days × ₹8,000 = ₹16,000" (DAILY), "₹7,500" (FLEXIBLE / unknown, or
 * when the times or rate needed for the maths are missing).
 */
export function rateMaths(input: PendingCardInput, units: PendingCardUnits = EN_UNITS): string {
  const total = formatINR(input.amount)
  if (input.rateType === 'HOURLY') {
    const { hours, rate } = hireHoursAndRate(
      { amount: input.amount, durationHours: input.durationHours, snapshotHourlyRate: input.snapshotHourlyRate },
      { hourlyRate: input.hourlyRate, minDurationHours: input.minDurationHours },
      input.startTime,
      input.endTime,
    )
    if (hours && rate) return `${formatHours(hours)} ${units.hr} × ${formatINR(rate)} = ${total}`
  }
  if (input.rateType === 'DAILY' && input.dailyRate) {
    const days = Math.max(1, input.days ?? 1)
    return `${days} ${days === 1 ? units.day : units.days} × ${formatINR(input.dailyRate)} = ${total}`
  }
  return total
}

/** The full line: date · time range · rate maths (parts that are missing are left out). */
export function pendingCardLine(input: PendingCardInput, units: PendingCardUnits = EN_UNITS): string {
  return [input.date, timeRange(input.startTime, input.endTime), rateMaths(input, units)]
    .filter(Boolean)
    .join(' · ')
}

/** Inclusive day count between two booking dates (ISO strings or Dates). */
export function bookingDays(fromDate: string | Date, toDate: string | Date): number {
  const from = new Date(fromDate).getTime()
  const to = new Date(toDate).getTime()
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 1
  return Math.round((to - from) / 86_400_000) + 1
}

/**
 * The warning text when the event sells more seats than the venue holds,
 * or null. `template` has {seats} and {capacity} placeholders.
 */
export function capacityWarning(
  seats: number | null | undefined,
  capacity: number | null | undefined,
  template = 'This event is selling {seats} seats — your venue holds {capacity}.',
): string | null {
  if (seats == null || capacity == null || !(capacity > 0)) return null
  if (!(seats > capacity)) return null
  return template.replace('{seats}', String(seats)).replace('{capacity}', String(capacity))
}

export type PendingPrimaryAction = 'CONFIRM' | 'CASH_ONLY'

/** With no UPI ID on file, accepting online fails (UPI_REQUIRED), so cash only goes first. */
export function primaryAction(hasUpi: boolean): PendingPrimaryAction {
  return hasUpi ? 'CONFIRM' : 'CASH_ONLY'
}

/**
 * BUG-2612-019 - venue-requests page order: requests waiting on the caller
 * (PENDING, and the last offer is not theirs) go first, in their original
 * order; everything else follows, also in its original order.
 */
export function splitNeedsResponse<T extends { status: string; offers: { proposedBy: string }[] }>(
  requests: T[],
  callerSide: string | null | undefined,
): { needsResponse: T[]; rest: T[] } {
  const needsResponse: T[] = []
  const rest: T[] = []
  for (const r of requests) {
    const last = r.offers[r.offers.length - 1]
    const waitingOnCaller = r.status === 'PENDING' && !!callerSide && (!last || last.proposedBy !== callerSide)
    ;(waitingOnCaller ? needsResponse : rest).push(r)
  }
  return { needsResponse, rest }
}

// B6 item 6 (23 Dec phone test) - finished requests (accepted, declined,
// expired) go under "Past", below the ones still open.
export const FINISHED_REQUEST_STATUSES = ['ACCEPTED', 'DECLINED', 'EXPIRED'] as const

export function splitFinished<T extends { status: string }>(requests: T[]): { open: T[]; past: T[] } {
  const open: T[] = []
  const past: T[] = []
  for (const r of requests) ((FINISHED_REQUEST_STATUSES as readonly string[]).includes(r.status) ? past : open).push(r)
  return { open, past }
}
