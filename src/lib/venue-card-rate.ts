// BUG-2612-046 - the My Venues card said the rate type twice: the tile read
// "Hourly" (caption "Rate Type") and the line under it "Hourly · ₹2,000/hr".
// Now the tile carries the rate itself ("₹2,000/hr", "₹8,000/day" or
// "Flexible") under the caption "Rate", and the line under it only appears
// where it adds something: "Rate on request" for a flexible venue, or the
// full "Hourly · ₹2,000/hr" on a numbered-seat venue whose tile is the
// per-seat price instead.
import { formatINR } from './money-display'

export type CardRateVenue = {
  seatingMode?: string | null
  rateType?: string | null
  hourlyRate?: number | null
  dailyRate?: number | null
}

export type CardRateText = {
  hourlyAmount: string // "{amount}/hr"
  dailyAmount: string // "{amount}/day"
  rateFlexible: string // "Flexible"
  hourlyRate: string // "Hourly · {amount}/hr"
  dailyRate: string // "Daily · {amount}/day"
  flexibleRate: string // "Flexible rate"
  rateOnRequest: string // "Rate on request"
}

export function venueCardRate(venue: CardRateVenue, t: CardRateText): { tile: string | null; line: string | null } {
  const hourly = venue.rateType === 'HOURLY' && venue.hourlyRate ? formatINR(venue.hourlyRate) : null
  const daily = venue.rateType === 'DAILY' && venue.dailyRate ? formatINR(venue.dailyRate) : null
  if (venue.seatingMode === 'NUMBERED') {
    // The tile is the per-seat price; the line is the only place the rental rate shows.
    const line = hourly ? t.hourlyRate.replace('{amount}', hourly) : daily ? t.dailyRate.replace('{amount}', daily) : t.flexibleRate
    return { tile: null, line }
  }
  if (hourly) return { tile: t.hourlyAmount.replace('{amount}', hourly), line: null }
  if (daily) return { tile: t.dailyAmount.replace('{amount}', daily), line: null }
  return { tile: t.rateFlexible, line: t.rateOnRequest }
}
