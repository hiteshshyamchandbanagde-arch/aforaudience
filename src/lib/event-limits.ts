// BUG-2612-020 - limits on event create AND edit, one pure validator shared
// by POST /api/events, PATCH /api/events/[id] and the create/edit forms, so
// the client check and the server check can't drift apart. (A saved QA test
// event had 100 seats at an 80-capacity venue, and another had 100000 seats.)
//
// Rules (Hitesh + chat, 20 Dec 2026):
// - with a venue: total seats 1..venue capacity (the seat map total for a
//   seat-mapped venue);
// - without a venue: total seats 1..10,000;
// - ticket price / section price: ₹0..₹50,000 per ticket (free events skip).
// Buy-in and max-per-booking keep their own rules elsewhere.

export const MAX_SEATS_WITHOUT_VENUE = 10_000
export const MAX_TICKET_PRICE = 50_000

export type EventLimitCode =
  | 'SEATS_OVER_VENUE_CAPACITY'
  | 'SEATS_OUT_OF_RANGE'
  | 'TICKET_PRICE_TOO_HIGH'
  | 'TICKET_PRICE_INVALID'

export type EventLimitField = 'totalSeats' | 'ticketPrice' | 'ticketTiers'

export interface EventLimitError {
  code: EventLimitCode
  field: EventLimitField
  /** English message for the API response; forms use their dictionary. */
  message: string
  /** The number the message is about (capacity, max seats or max price). */
  limit: number
}

export interface EventLimitInput {
  /** Raw total seats from the body/form. undefined/'' = not being changed. */
  totalSeats?: unknown
  /** Seats the chosen venue holds; null/undefined = no venue. */
  venueCapacity?: number | null
  isFree?: boolean
  /** Raw flat ticket price. undefined/null/'' = not set. */
  ticketPrice?: unknown
  /** Raw per-section prices (ticketTiers[].price). */
  tierPrices?: unknown[]
}

const inr = (n: number) => n.toLocaleString('en-IN')

const isBlank = (v: unknown) => v === undefined || v === null || v === ''

/**
 * How many seats a venue holds: the seat map total for a seat-mapped venue
 * (numbered Seat rows, else the seat-map sections), otherwise its capacity.
 */
export function venueSeatCapacity(venue: {
  capacity: number
  seatingMode?: string | null
  numberedSeatCount?: number | null
  seatMap?: unknown
}): number {
  if (venue.seatingMode === 'NUMBERED' && (venue.numberedSeatCount ?? 0) > 0) {
    return venue.numberedSeatCount as number
  }
  const sections = (venue.seatMap as { sections?: { seats?: unknown }[] } | null | undefined)?.sections
  if (Array.isArray(sections)) {
    const total = sections.reduce((sum, s) => sum + (Number(s?.seats) || 0), 0)
    if (total > 0) return total
  }
  return venue.capacity
}

function checkPrice(raw: unknown, field: EventLimitField): EventLimitError | null {
  if (isBlank(raw)) return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) {
    return {
      code: 'TICKET_PRICE_INVALID',
      field,
      message: `Ticket price must be a number from ₹0 to ₹${inr(MAX_TICKET_PRICE)}.`,
      limit: MAX_TICKET_PRICE,
    }
  }
  if (n > MAX_TICKET_PRICE) {
    return {
      code: 'TICKET_PRICE_TOO_HIGH',
      field,
      message: `Ticket price can be at most ₹${inr(MAX_TICKET_PRICE)}.`,
      limit: MAX_TICKET_PRICE,
    }
  }
  return null
}

/** First broken limit, or null when the event is within every limit. */
export function checkEventLimits(input: EventLimitInput): EventLimitError | null {
  if (!isBlank(input.totalSeats)) {
    const seats = Number(input.totalSeats)
    const cap = input.venueCapacity
    if (cap !== null && cap !== undefined && cap > 0) {
      if (Number.isFinite(seats) && seats > cap) {
        return {
          code: 'SEATS_OVER_VENUE_CAPACITY',
          field: 'totalSeats',
          message: `This venue holds ${inr(cap)}. Lower total seats to ${inr(cap)} or fewer.`,
          limit: cap,
        }
      }
      if (!Number.isInteger(seats) || seats < 1) {
        return {
          code: 'SEATS_OUT_OF_RANGE',
          field: 'totalSeats',
          message: `Total seats must be a whole number from 1 to ${inr(cap)}.`,
          limit: cap,
        }
      }
    } else if (!Number.isInteger(seats) || seats < 1 || seats > MAX_SEATS_WITHOUT_VENUE) {
      return {
        code: 'SEATS_OUT_OF_RANGE',
        field: 'totalSeats',
        message: `Total seats must be a whole number from 1 to ${inr(MAX_SEATS_WITHOUT_VENUE)}.`,
        limit: MAX_SEATS_WITHOUT_VENUE,
      }
    }
  }

  if (input.isFree) return null

  const flat = checkPrice(input.ticketPrice, 'ticketPrice')
  if (flat) return flat
  for (const p of input.tierPrices ?? []) {
    const err = checkPrice(p, 'ticketTiers')
    if (err) return err
  }
  return null
}

/** Dictionary strings the forms use for these errors (eventForm.*). */
export interface EventLimitText {
  seatsOverVenue: string
  seatsOutOfRange: string
  ticketPriceTooHigh: string
  ticketPriceInvalid: string
}

/**
 * The form's translated message for a limit error. `money` formats rupees
 * (formatINR on the client); seat counts use en-IN grouping.
 */
export function eventLimitMessage(
  err: Pick<EventLimitError, 'code' | 'limit'>,
  t: EventLimitText,
  money: (n: number) => string
): string {
  switch (err.code) {
    case 'SEATS_OVER_VENUE_CAPACITY':
      return t.seatsOverVenue.split('{capacity}').join(inr(err.limit))
    case 'SEATS_OUT_OF_RANGE':
      return t.seatsOutOfRange.replace('{max}', inr(err.limit))
    case 'TICKET_PRICE_TOO_HIGH':
      return t.ticketPriceTooHigh.replace('{max}', money(err.limit))
    case 'TICKET_PRICE_INVALID':
      return t.ticketPriceInvalid.replace('{max}', money(err.limit))
  }
}

/** A 400 body from the event routes that carries a limit error, if any. */
export function limitErrorFromResponse(data: unknown): Pick<EventLimitError, 'code' | 'field' | 'limit'> | null {
  const d = data as { code?: unknown; field?: unknown; limit?: unknown } | null
  const codes: EventLimitCode[] = ['SEATS_OVER_VENUE_CAPACITY', 'SEATS_OUT_OF_RANGE', 'TICKET_PRICE_TOO_HIGH', 'TICKET_PRICE_INVALID']
  if (!d || !codes.includes(d.code as EventLimitCode) || typeof d.limit !== 'number') return null
  const field = (['totalSeats', 'ticketPrice', 'ticketTiers'] as const).find((f) => f === d.field) ?? 'totalSeats'
  return { code: d.code as EventLimitCode, field, limit: d.limit }
}
