// GEN-2612-010 (22 Dec 2026) - venue rental rates on the public venue page
// are for organisers only. Pure helpers; the venue page (server component)
// decides with these and only then puts a rate into the client props, so
// non-organisers never get the numbers in the HTML or the RSC payload.

export type RateViewer = {
  userId: string
  role: string // User.role
  organiserApproved: boolean | null // null = no Organiser row
} | null

export type RateVenue = { ownerUserId: string | null }

// 'rates'   - approved organiser, the venue's own owner, or an admin
// 'pending' - applied as organiser, not approved yet
// 'guest'   - logged out, audience, artists, other venue owners
export type VenueRateAccess = 'rates' | 'pending' | 'guest'

export function venueRateAccess(user: RateViewer, venue: RateVenue): VenueRateAccess {
  if (!user) return 'guest'
  if (user.role === 'ADMIN') return 'rates'
  if (venue.ownerUserId && venue.ownerUserId === user.userId) return 'rates'
  if (user.organiserApproved === true) return 'rates'
  if (user.organiserApproved === false) return 'pending'
  return 'guest'
}

export function canSeeVenueRates(user: RateViewer, venue: RateVenue): boolean {
  return venueRateAccess(user, venue) === 'rates'
}

export type RateInput = {
  rateType: 'HOURLY' | 'DAILY' | 'FLEXIBLE' | null
  hourlyRate: number | null
  dailyRate: number | null
  dayRates: { hourlyRate: number | null; dailyRate: number | null }[]
}

// What the page may show: a "from" amount (the lowest of the base rate and
// any per-day override), never a quote for a date. FLEXIBLE, an unset rate
// type, or no positive rate -> "on request".
export type RateSummary = { kind: 'hourly' | 'daily'; from: number } | { kind: 'request' }

export function venueRateSummary(v: RateInput): RateSummary {
  if (v.rateType !== 'HOURLY' && v.rateType !== 'DAILY') return { kind: 'request' }
  const field = v.rateType === 'HOURLY' ? 'hourlyRate' : 'dailyRate'
  const amounts = [v[field], ...v.dayRates.map((d) => d[field])].filter(
    (n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0,
  )
  if (amounts.length === 0) return { kind: 'request' }
  return { kind: v.rateType === 'HOURLY' ? 'hourly' : 'daily', from: Math.min(...amounts) }
}

// The public venue APIs (GET /api/venues, GET /api/venues/[id]) return the
// raw Venue row. For anyone canSeeVenueRates says no to, the rental numbers
// are blanked (rateType stays: "hourly / daily / flexible" is not a price).
export function redactVenueRates<T extends { hourlyRate?: number | null; dailyRate?: number | null; dayRates?: unknown[] }>(venue: T): T {
  const out = { ...venue, hourlyRate: null, dailyRate: null }
  if ('dayRates' in venue) out.dayRates = []
  return out
}
