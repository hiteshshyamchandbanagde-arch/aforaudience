// B1 / 23 Dec 2026 - DB side of the venue slot rule (src/lib/venue-slot.ts).
import prisma from '@/lib/prisma'
import { candidateDateRange, findSlotConflict, type SlotBooking } from '@/lib/venue-slot'

const eventSlot = { select: { date: true, startTime: true, endTime: true } } as const

/**
 * A CONFIRMED booking at the same venue whose real slot overlaps this one
 * (event date + start/end time, past midnight included), else null.
 */
export async function findVenueSlotConflict(b: {
  id: string
  venueId: string
  fromDate: Date
  toDate: Date
  eventId?: string | null
  event?: SlotBooking['event']
}): Promise<{ id: string } | null> {
  const event =
    b.event !== undefined ? b.event : b.eventId ? await prisma.event.findUnique({ where: { id: b.eventId }, ...eventSlot }) : null
  const range = candidateDateRange(b)
  const candidates = await prisma.venueBooking.findMany({
    where: { venueId: b.venueId, status: 'CONFIRMED', id: { not: b.id }, fromDate: { lte: range.lte }, toDate: { gte: range.gte } },
    select: { id: true, fromDate: true, toDate: true, eventId: true },
  })
  if (candidates.length === 0) return null
  const evIds = candidates.map((c) => c.eventId).filter((x): x is string => Boolean(x))
  const evs = evIds.length ? await prisma.event.findMany({ where: { id: { in: evIds } }, select: { id: true, ...eventSlot.select } }) : []
  const byId = new Map(evs.map((e) => [e.id, e]))
  const hit = findSlotConflict(
    { id: b.id, fromDate: b.fromDate, toDate: b.toDate, event },
    candidates.map((c) => ({ id: c.id, fromDate: c.fromDate, toDate: c.toDate, event: c.eventId ? byId.get(c.eventId) ?? null : null })),
  )
  return hit ? { id: hit.id } : null
}
