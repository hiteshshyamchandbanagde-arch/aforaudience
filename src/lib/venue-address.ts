// BUG-2612-003 - one display string for a venue's address.
//
// Venues created via Google Places store the full formatted address in
// Venue.address ("..., Koregaon Park, Pune, Maharashtra 411001, India"), and
// pages used to append city/state again ("..., India, Pune, Maharashtra").
// This appends city / state only when the address does not already contain
// them as a whole word (case-insensitive), so short manually-typed addresses
// ("Shop 4, FC Road") still get "Pune, Maharashtra" added.

export type VenueAddressParts = {
  address?: string | null
  city?: string | null
  state?: string | null
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** True when `text` contains `word` as a whole word/phrase (case-insensitive). */
export function containsWord(text: string, word: string): boolean {
  const w = word.trim()
  if (!w) return false
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(w)}(?=$|[^\\p{L}\\p{N}])`, 'iu')
  return re.test(text)
}

export function formatVenueAddress(
  venue: VenueAddressParts,
  opts: { withState?: boolean } = {},
): string {
  const withState = opts.withState ?? true
  const address = (venue.address ?? '').trim()
  const parts: string[] = address ? [address] : []
  const extras = [venue.city, withState ? venue.state : null]
  for (const raw of extras) {
    const value = (raw ?? '').trim()
    if (!value) continue
    const current = parts.join(', ')
    if (containsWord(current, value)) continue
    parts.push(value)
  }
  return parts.join(', ')
}
