// B1 / 23 Dec 2026 (P0) - an event keeps selling after its confirmed venue
// is cancelled. Pure rule + copy, self-tested in scripts/venue-lost.test.ts.
//
// An event has LOST its venue when it HAS had a venue booking that was
// CONFIRMED (confirmedAt set) and is now CANCELLED, and has no CONFIRMED
// booking now. Events that never had a venue booking (own venue, seeded
// events) keep selling. A new CONFIRMED booking makes it false again, so
// sales reopen by themselves. No enum value or column: derived from rows.

export type VenueLostBooking = {
  status: string
  confirmedAt?: Date | string | null
}

export function isVenueLost(_event: { id?: string } | null | undefined, venueBookings: VenueLostBooking[] | null | undefined): boolean {
  const list = venueBookings ?? []
  if (list.some((b) => b.status === 'CONFIRMED')) return false
  return list.some((b) => (b.status === 'CANCELLED' || b.status === 'REFUNDED') && Boolean(b.confirmedAt))
}

/** The fields to load per booking (prisma select) for isVenueLost. */
export const VENUE_LOST_SELECT = { status: true, confirmedAt: true } as const

export const VENUE_LOST_MESSAGE = 'Venue change in progress. Ticket sales are paused.'
export const VENUE_LOST_CODE = 'VENUE_CHANGE'

/** 409 body every blocked sale route returns. */
export function venueLostBody(): { error: string; code: string } {
  return { error: VENUE_LOST_MESSAGE, code: VENUE_LOST_CODE }
}

type Push = { title: string; body: string; url: string }

/** B4 - to the organiser: names the event, the date, tickets sold; opens the event page. */
export function organiserVenueLostPush(p: { eventId: string; eventTitle: string; dateLabel: string; ticketsSold: number; refundLine?: string | null }): Push {
  const sold = p.ticketsSold === 1 ? '1 ticket is sold' : `${p.ticketsSold} tickets are sold`
  return {
    title: `Venue cancelled: ${p.eventTitle}`,
    body: `The venue owner cancelled the venue for ${p.eventTitle} on ${p.dateLabel}. ${sold}. ${p.refundLine ? `${p.refundLine} ` : ''}Choose another venue or cancel the event.`,
    url: `/dashboard/organiser/events/${p.eventId}`,
  }
}

/** B5 - to ticket holders and confirmed artists (one push each). */
export function holderVenueLostPush(p: { eventTitle: string; url: string }): Push {
  return {
    title: `Venue change for ${p.eventTitle}`,
    body: `Venue change for ${p.eventTitle}. The organiser is finding a new venue. Your ticket stays valid; we'll tell you the new venue or refund you if the show is cancelled.`,
    url: p.url,
  }
}

/** B5 - artist wording (no ticket). */
export function artistVenueLostPush(p: { eventTitle: string; url: string }): Push {
  return {
    title: `Venue change for ${p.eventTitle}`,
    body: `Venue change for ${p.eventTitle}. The organiser is finding a new venue. We'll tell you the new venue, or if the show is cancelled.`,
    url: p.url,
  }
}

/**
 * B3 - what the public page may show of the venue. While the venue is lost
 * the cancelled venue's name and address are hidden.
 */
export function publicVenueOrNull<V>(venue: V | null | undefined, lost: boolean): V | null {
  return lost ? null : venue ?? null
}

// B1 FIX-1 (23 Dec 2026) - what a captured payment does once the venue is
// lost. A ticket CONFIRMED before the venue went stays valid: a late or
// retried payment.captured webhook must not cancel or refund it. Only a
// still-PENDING booking is cancelled; an already CANCELLED/REFUNDED one is
// refunded (the refund claim keeps that to once).
export type VenueLostCaptureAction = 'cancel_and_refund' | 'refund_only' | 'none'
export function venueLostCaptureAction(status: string | null | undefined, venueLost: boolean): VenueLostCaptureAction {
  if (!venueLost) return 'none'
  if (status === 'PENDING') return 'cancel_and_refund'
  if (status === 'CANCELLED' || status === 'REFUNDED') return 'refund_only'
  return 'none'
}

// B7 item 4 (23 Dec) - the guest ticket follows the buyer's card: while
// the venue is lost the old venue is hidden and the line reads "Venue
// change in progress" (also in the guest ticket PDF).
export const VENUE_CHANGE_LABEL = 'Venue change in progress'

/** The venue as a ticket (card or PDF) may show it. */
export function ticketVenueFields(venue: { name: string; city: string | null } | null | undefined, lost: boolean): { venueName: string | null; venueCity: string | null } {
  if (lost) return { venueName: VENUE_CHANGE_LABEL, venueCity: null }
  return { venueName: venue?.name ?? null, venueCity: venue?.city ?? null }
}

/** A guest request / guest ticket row with the lost venue hidden and flagged. */
export function hideLostVenue<T extends { booking: { event: { id: string; venue?: unknown } } }>(tag: T, lost: Set<string>): T {
  if (!lost.has(tag.booking.event.id)) return tag
  return { ...tag, booking: { ...tag.booking, event: { ...tag.booking.event, venue: null, venueLost: true } } }
}
