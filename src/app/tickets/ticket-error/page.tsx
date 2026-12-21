import TicketErrorClient from './TicketErrorClient'

// BUG-2612-028 - where GET /api/bookings/[id]/ticket sends a browser
// when the PDF could not be made, instead of a raw
// {"error":"Failed to generate ticket"} JSON page.
export default async function TicketErrorPage({ searchParams }: { searchParams: Promise<{ booking?: string }> }) {
  const { booking } = await searchParams
  return <TicketErrorClient bookingId={typeof booking === 'string' ? booking : null} />
}
