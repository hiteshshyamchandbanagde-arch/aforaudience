// Batch 4 C2 item 1 (25 Dec 2026) - what the artist's card shows when the
// organiser changed a booked show (date, time, city or venue) and the
// Stay / Leave offer is open. Built on the server (api/artists/me) from
// lineupRefundOffer + lineupOfferUntil; the client only renders it.
//   money 'refund'   - a buy-in comes back in full ("Leave with full refund until")
//   money 'fee_paid' - a fee the organiser already paid: the artist pays it back in 7 days
//   money 'none'     - nothing was paid (free slot, or still waiting for payment)
import { eventStartInstant } from '@/lib/refund-policy'
import { lineupOfferUntil, lineupRefundOffer, venueMovedRow, type VenueChangeRow } from '@/lib/venue-change-refund'

export type LineupVenueRow = VenueChangeRow & { venue?: { name?: string | null; city?: string | null } | null }

export type LineupChangeCard =
  | { open: false }
  | {
      open: true
      kind: 'schedule_changed' | 'venue_lost' | 'venue_moved'
      until: string
      was: { startAt: string; city: string | null; venueName: string | null }
      now: { startAt: string; city: string | null; venueName: string | null }
      money: 'none' | 'refund' | 'fee_paid'
      amount: number
      online: boolean
    }

type Row = {
  cancelledAt: Date | string | null
  createdAt: Date | string
  agreedStartAt: Date | string | null
  agreedCity: string | null
  compensationType?: string | null
  feeAmount?: number | null
  buyInAmount?: number | null
  directPayStatus?: string | null
  onlinePaymentId?: string | null
  buyInCarriedFromId?: string | null
}

/** What leaving inside the offer means for money (same cases as lineupLeaveData). */
export function lineupLeaveMoney(row: Row): { money: 'none' | 'refund' | 'fee_paid'; amount: number; online: boolean } {
  const amount = row.compensationType === 'BUY_IN' ? row.buyInAmount ?? 0 : row.compensationType === 'PAID' ? row.feeAmount ?? 0 : 0
  const online = !!row.onlinePaymentId || !!row.buyInCarriedFromId
  const paid = row.directPayStatus === 'CONFIRMED' || row.directPayStatus === 'PAID_MARKED' || online
  if (amount <= 0) return { money: 'none', amount: 0, online: false }
  if (row.compensationType === 'BUY_IN' && (paid || !row.directPayStatus)) return { money: 'refund', amount, online }
  if (row.compensationType === 'PAID' && paid) return { money: 'fee_paid', amount, online }
  return { money: 'none', amount: 0, online: false }
}

const iso = (d: Date) => d.toISOString()
const tm = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : NaN)

export function lineupChangeCard(p: {
  performance: Row
  event: { status?: string; date: Date | string; startTime: string; scheduleChangedAt?: Date | string | null; venue?: { name?: string | null; city?: string | null } | null }
  venueBookings: LineupVenueRow[] | null | undefined
  now: Date
}): LineupChangeCard {
  const offer = lineupRefundOffer({ performance: p.performance, event: p.event, venueBookings: p.venueBookings, now: p.now })
  if (!offer.open) return { open: false }
  const start = eventStartInstant(p.event.date, p.event.startTime)
  const moved = venueMovedRow(p.venueBookings, p.performance.createdAt)
  const until = lineupOfferUntil(offer, start, moved?.confirmedAt)
  if (!until) return { open: false }
  const nowVenue = { name: p.event.venue?.name ?? null, city: p.event.venue?.city ?? null }
  // The venue the artist agreed to: the last one confirmed before the row was taken and since lost.
  const lost = (p.venueBookings ?? [])
    .filter((r) => (r.status === 'CANCELLED' || r.status === 'REFUNDED') && r.confirmedAt && tm(r.confirmedAt) <= tm(p.performance.createdAt))
    .sort((a, b) => tm(b.confirmedAt) - tm(a.confirmedAt))[0]
  const wasStart = offer.kind === 'schedule_changed' && p.performance.agreedStartAt ? new Date(p.performance.agreedStartAt) : start
  const wasCity = offer.kind === 'schedule_changed' ? p.performance.agreedCity : lost?.venue?.city ?? p.performance.agreedCity ?? nowVenue.city
  const wasVenue = offer.kind === 'schedule_changed' ? (wasCity === nowVenue.city ? nowVenue.name : null) : lost?.venue?.name ?? null
  return {
    open: true,
    kind: offer.kind,
    until: iso(until),
    was: { startAt: iso(wasStart), city: wasCity ?? null, venueName: wasVenue },
    now: { startAt: iso(start), city: nowVenue.city, venueName: offer.kind === 'venue_lost' ? null : nowVenue.name },
    ...lineupLeaveMoney(p.performance),
  }
}
