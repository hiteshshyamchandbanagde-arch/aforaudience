// BUG-2612-017 (Hitesh, 15 Dec 2026): one person can be the +1 of only one
// artist per event, and never their own +1. Pure so it can be self-tested
// (scripts/plus-one-rule.test.ts); confirmPlusOne in src/lib/plus-one.ts
// loads the rows and calls it inside its per-user-per-event lock.

export type PlusOnePledgeRow = {
  performanceId: string
  eventId: string
  // The public display name of that performance's artist (User.displayName),
  // never the login username. null = they haven't set one.
  artistDisplayName: string | null
  booking: { status: string; expiresAt: Date | null }
}

export type PlusOneConflict =
  | { code: 'OWN_PERFORMANCE' }
  | { code: 'ALREADY_SUPPORTING'; performanceId: string; artistDisplayName: string | null }

// Same "booking still holds" rule as holdingBookingWhere() in
// src/lib/event-occupancy.ts: CONFIRMED, or PENDING and not expired.
export function bookingHolds(b: { status: string; expiresAt: Date | null }, now: Date): boolean {
  if (b.status === 'CONFIRMED') return true
  if (b.status === 'PENDING') return b.expiresAt === null || b.expiresAt > now
  return false
}

// The performance on this event the user is already a +1 for (booking still
// holding), or null. Used by both the refusal and the UI status.
export function supportingPledge(
  eventId: string,
  pledges: PlusOnePledgeRow[],
  now: Date,
  exceptPerformanceId?: string
): PlusOnePledgeRow | null {
  return (
    pledges.find(
      (p) => p.eventId === eventId && p.performanceId !== exceptPerformanceId && bookingHolds(p.booking, now)
    ) ?? null
  )
}

export function plusOneConflict(
  userId: string,
  performance: { id: string; eventId: string; artistUserId: string },
  pledges: PlusOnePledgeRow[],
  now: Date
): PlusOneConflict | null {
  if (performance.artistUserId === userId) return { code: 'OWN_PERFORMANCE' }
  const other = supportingPledge(performance.eventId, pledges, now, performance.id)
  if (other) return { code: 'ALREADY_SUPPORTING', performanceId: other.performanceId, artistDisplayName: other.artistDisplayName }
  return null
}

export function plusOneConflictMessage(c: PlusOneConflict): string {
  if (c.code === 'OWN_PERFORMANCE') return "You can't be your own +1."
  const who = c.artistDisplayName ? `${c.artistDisplayName}'s` : "another artist's"
  return `You're already ${who} +1 for this show. One person can support one artist per show.`
}
