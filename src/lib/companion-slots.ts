// BUG-2612-029 - how many more friends a booking can tag: seats - 1 (the
// booker holds one seat), minus tags not DECLINED. Same cap the API
// enforces (GET/PATCH /api/bookings/[id]/companions, maxCompanions).
// Pure; scripts/companion-tagging-reach.test.ts.

export function freeTagSlots(seats: number, tags: { status: string }[]): number {
  const max = Math.max(0, Math.floor(seats || 0) - 1)
  const used = tags.filter((t) => t.status !== 'DECLINED').length
  return Math.max(0, max - used)
}

/** My Tickets shows "Tag friends" for a live, upcoming booking with 2+ seats and a free slot. */
export function showTagFriends(b: { status: string; seats: number; tags: { status: string }[]; isPast: boolean }): boolean {
  return b.status === 'CONFIRMED' && !b.isPast && b.seats >= 2 && freeTagSlots(b.seats, b.tags) > 0
}
