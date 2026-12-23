// B1 / 23 Dec 2026 (P0) - DB side of isVenueLost (src/lib/venue-lost.ts).
import prisma from '@/lib/prisma'
import { isVenueLost, VENUE_LOST_SELECT } from '@/lib/venue-lost'

/** True while the event's confirmed venue was cancelled and no new one is confirmed. */
export async function isEventVenueLost(eventId: string | null | undefined): Promise<boolean> {
  if (!eventId) return false
  const rows = await prisma.venueBooking.findMany({ where: { eventId }, select: VENUE_LOST_SELECT })
  return isVenueLost({ id: eventId }, rows)
}

/** Many events at once (event cards). Returns the set of event ids whose venue is lost. */
export async function venueLostEventIds(eventIds: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  const ids = [...new Set(eventIds.filter(Boolean))]
  if (ids.length === 0) return out
  const rows = await prisma.venueBooking.findMany({
    where: { eventId: { in: ids }, status: { in: ['CANCELLED', 'REFUNDED', 'CONFIRMED'] } },
    select: { eventId: true, ...VENUE_LOST_SELECT },
  })
  const by = new Map<string, { status: string; confirmedAt: Date | null }[]>()
  for (const r of rows) if (r.eventId) by.set(r.eventId, [...(by.get(r.eventId) ?? []), r])
  for (const [id, list] of by) if (isVenueLost({ id }, list)) out.add(id)
  return out
}
