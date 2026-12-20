// BUG-2612-020 - server side of src/lib/event-limits.ts: how many seats a
// venue holds, read from the DB (seat map total for a numbered venue).
import prisma from '@/lib/prisma'
import { venueSeatCapacity } from '@/lib/event-limits'

/** Seats the venue holds, or null when there is no venue / it isn't found. */
export async function loadVenueSeatCapacity(venueId: string | null | undefined): Promise<number | null> {
  if (!venueId) return null
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { capacity: true, seatingMode: true, seatMap: true },
  })
  if (!venue) return null
  const numberedSeatCount = venue.seatingMode === 'NUMBERED'
    ? await prisma.seat.count({ where: { venueId } })
    : null
  return venueSeatCapacity({ ...venue, numberedSeatCount })
}
