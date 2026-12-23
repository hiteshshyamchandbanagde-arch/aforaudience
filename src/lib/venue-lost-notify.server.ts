// B4/B5 (23 Dec 2026) - pushes when an event loses its confirmed venue:
// the organiser (event, date, tickets sold; opens the event page), then one
// push to each ticket holder and each confirmed artist.
import prisma from '@/lib/prisma'
import { sendPushToUser } from '@/lib/push'
import { formatDate } from '@/lib/format-date'
import { bookingPeople } from '@/lib/checkin-counts'
import { artistVenueLostPush, holderVenueLostPush, organiserVenueLostPush } from '@/lib/venue-lost'
import { isEventVenueLost } from '@/lib/venue-lost.server'

export async function notifyVenueLost(eventId: string, opts: { refundLine?: string | null } = {}): Promise<void> {
  if (!(await isEventVenueLost(eventId))) return
  const ev = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, title: true, date: true, organiser: { select: { userId: true } } },
  })
  if (!ev) return
  const tickets = await prisma.booking.findMany({ where: { eventId, status: 'CONFIRMED' }, select: { userId: true, seats: true } })
  const ticketsSold = tickets.reduce((n, t) => n + bookingPeople(t.seats), 0)
  await sendPushToUser(ev.organiser.userId, organiserVenueLostPush({ eventId: ev.id, eventTitle: ev.title, dateLabel: formatDate(ev.date, 'medium', 'en'), ticketsSold, refundLine: opts.refundLine }))
  const holders = [...new Set(tickets.map((t) => t.userId))].filter((u) => u !== ev.organiser.userId)
  for (const u of holders) await sendPushToUser(u, holderVenueLostPush({ eventTitle: ev.title, url: '/tickets' }))
  const perfs = await prisma.performance.findMany({ where: { eventId, cancelledAt: null }, select: { artist: { select: { userId: true } } } })
  const artists = [...new Set(perfs.map((p) => p.artist.userId))].filter((u) => u !== ev.organiser.userId && !holders.includes(u))
  for (const u of artists) await sendPushToUser(u, artistVenueLostPush({ eventTitle: ev.title, url: `/events/${ev.id}` }))
}
