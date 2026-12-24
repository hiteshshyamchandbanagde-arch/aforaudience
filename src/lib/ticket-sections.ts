// FEAT-2608-006 date sections for My Tickets, moved here from the page so
// they can be tested. B6 item 6 (23 Dec phone test): cancelled and refunded
// tickets get their own "Cancelled" section at the end instead of sitting
// in Today/Upcoming next to tickets the holder can still use.
export type TicketSection = 'today' | 'weekend' | 'upcoming' | 'past' | 'cancelled'

export const TICKET_SECTION_ORDER: TicketSection[] = ['today', 'weekend', 'upcoming', 'past', 'cancelled']

export function ticketSection(start: Date, status: string, now: Date = new Date()): TicketSection {
  if (status === 'CANCELLED' || status === 'REFUNDED') return 'cancelled'
  if (start.getTime() <= now.getTime()) return 'past'
  if (start.toDateString() === now.toDateString()) return 'today'
  const diffDays = (start.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)
  const day = start.getDay() // 0 = Sun, 6 = Sat
  if (diffDays <= 7 && (day === 0 || day === 6)) return 'weekend'
  return 'upcoming'
}
