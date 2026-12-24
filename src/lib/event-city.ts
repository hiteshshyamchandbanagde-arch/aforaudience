// B9-2 (23 Dec 2026) - an event that lost its venue keeps its city.
// The public API hides the lost venue (venue: null, venueLost: true) but must
// still say which city the show is in, or the city list drops it. Only the
// city travels: never the cancelled venue's name or address.
// Pure, self-tested in scripts/event-city.test.ts.

import { sameCity } from './city-english'

export const ALL_CITIES = 'All Cities'

type CityCarrier = { venue?: { city?: string | null } | null; city?: string | null }

/** The event's city: from its venue, else the separate `city` field. */
export function eventCity(e: CityCarrier): string | null {
  return e.venue?.city || e.city || null
}

/** Does the event belong in the selected city's list? "All Cities" lists everything. */
export function matchesCity(e: CityCarrier, selected: string | null | undefined): boolean {
  if (!selected || selected === ALL_CITIES) return true
  // 24 Dec - venues saved as "नई दिल्ली" belong under "New Delhi": compare the English name on both sides.
  return sameCity(eventCity(e), selected)
}

/**
 * Public shape of an event row: a lost venue becomes venue null + venueLost
 * true + city (the venue's city only). A normal row gains `city` too.
 */
export function publicVenueShape<T extends { venue?: { city?: string | null } | null }>(
  e: T,
  lost: boolean,
): T & { city: string | null; venueLost?: true } {
  const city = e.venue?.city || null
  if (!lost) return { ...e, city }
  return { ...e, venue: null, venueLost: true, city }
}
