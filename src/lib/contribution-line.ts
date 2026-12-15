// 30 Nov walkthrough follow-up - the "You're going" screen
// (ContributionMoment.tsx) said "supporting {event title}'s show" whenever
// the lineup was empty, because the old resolveArtistName() fell back to
// the event title. The line now names who the booking supports:
//   1. the artist this booking is a +1 for (PlusOne -> Performance),
//   2. else the headliner (first lineup slot, the app's usual read),
//   3. else the organiser,
//   4. else "supporting the show at {event}" - never "{title}'s show".
// Pure, so scripts/contribution-line.test.ts covers it without a DB.

type Named = { displayName: string | null; name: string } | null | undefined

const nameOf = (u: Named) => (u ? (u.displayName || u.name || '').trim() || null : null)

/** Who the booking supports, by name: the +1's artist, else the headliner. Null when neither exists. */
export function resolveSupportedArtistName(
  plusOneArtists: Named[],
  lineup: { artist: { user: Named } }[]
): string | null {
  for (const u of plusOneArtists) {
    const n = nameOf(u)
    if (n) return n
  }
  return nameOf(lineup[0]?.artist.user)
}

export type ContributionLineCopy = {
  /** {count}, {name} */
  contributionLine: string
  /** {count}, {event} */
  contributionLineAtEvent: string
}

export function contributionLine(
  copy: ContributionLineCopy,
  supporterCount: number,
  target: { artistName?: string | null; organiserName?: string | null; eventTitle: string }
): string {
  const name = target.artistName?.trim() || target.organiserName?.trim()
  const count = String(supporterCount)
  if (name) return copy.contributionLine.replace('{count}', count).replace('{name}', name)
  return copy.contributionLineAtEvent.replace('{count}', count).replace('{event}', target.eventTitle)
}
