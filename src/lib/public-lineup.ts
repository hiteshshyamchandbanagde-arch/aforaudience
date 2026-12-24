// B9 (23 Dec 2026) - the ONE rule for every PUBLIC lineup (home, event
// list, event page, organiser/artist public pages, posters, search,
// SEO/JSON-LD, emails, PDFs). Pure (no prisma), self-tested in
// scripts/public-lineup.test.ts.
//
// An artist is advertised only when their Performance row:
//   - is not cancelled (cancelledAt null), and
//   - is not a buy-in still waiting for payment (same "confirmed" rule as
//     the artist's Share Poster, src/lib/artist-gig-state.ts), and
//   - each artist appears once (the earliest slot wins).
// Organiser and artist dashboards keep their full history: they do not
// use this file.

export const UNPAID_BUY_IN_STATUSES = ['AWAITING_PAYMENT', 'PAID_MARKED'] as const

/** Prisma `where` for Performance rows that may be shown publicly. */
export const PUBLIC_LINEUP_WHERE = {
  cancelledAt: null,
  OR: [
    { compensationType: { not: 'BUY_IN' as const } },
    { directPayStatus: null },
    { directPayStatus: { notIn: [...UNPAID_BUY_IN_STATUSES] } },
    { buyInAmount: null },
    { buyInAmount: { lte: 0 } },
  ],
}

export type PublicLineupRow = {
  artistId?: string | null
  artist?: unknown
  slot?: number | null
  cancelledAt?: Date | string | null
  compensationType?: string | null
  directPayStatus?: string | null
  buyInAmount?: number | null
}

/** Is this one row publicly advertisable? */
export function isPublicLineupRow(p: PublicLineupRow): boolean {
  if (p.cancelledAt) return false
  const unpaid =
    p.compensationType === 'BUY_IN' &&
    (UNPAID_BUY_IN_STATUSES as readonly string[]).includes(p.directPayStatus ?? '') &&
    (p.buyInAmount ?? 0) > 0
  return !unpaid
}

/**
 * The public lineup: confirmed rows only, each artist once (earliest slot),
 * in slot order. Rows without a slot keep their input order after slotted ones.
 */
export function publicLineup<T extends PublicLineupRow>(rows: readonly T[] | null | undefined): T[] {
  const kept = (rows ?? []).filter(isPublicLineupRow)
  const ordered = kept
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.slot ?? Number.MAX_SAFE_INTEGER) - (b.r.slot ?? Number.MAX_SAFE_INTEGER) || a.i - b.i)
    .map(({ r }) => r)
  const seen = new Set<string>()
  const out: T[] = []
  for (const r of ordered) {
    const key = r.artistId ?? (r.artist as { id?: string | null } | null | undefined)?.id ?? null
    if (key) {
      if (seen.has(key)) continue
      seen.add(key)
    }
    out.push(r)
  }
  return out
}

// 24 Dec - CAPACITY is not the public lineup. Every non-cancelled
// Performance row holds a slot, paid or not: the same rule as
// POST /api/applications (prisma.performance.count({ cancelledAt: null })).
// Readers that decide "full" (artist Find gigs, organiser poster) use this
// count, never publicLineup(...).length, which hides unpaid buy-ins.

/** Prisma `where` for Performance rows that occupy a slot. */
export const FILLED_SLOT_WHERE = { cancelledAt: null }

/** Number of rows holding a slot (pure twin of FILLED_SLOT_WHERE). */
export function countFilledSlots(rows: readonly { cancelledAt?: Date | string | null }[] | null | undefined): number {
  return (rows ?? []).filter((r) => !r.cancelledAt).length
}

/** Is the lineup full? No cap (null) is never full. */
export function isLineupFull(maxPerformers: number | null | undefined, filledSlots: number | null | undefined): boolean {
  if (maxPerformers === null || maxPerformers === undefined) return false
  return (filledSlots ?? 0) >= maxPerformers
}
