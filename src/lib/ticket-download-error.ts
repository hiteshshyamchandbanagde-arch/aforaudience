// BUG-2612-028 - GET /api/bookings/[id]/ticket failing for a browser
// (the My Tickets "Download PDF" link, the Retry button) sends it to
// /tickets/ticket-error/ (Retry + My Tickets) instead of showing the raw
// {"error":"Failed to generate ticket"} JSON. API callers (no text/html
// in Accept) keep the JSON error. Pure; scripts/ticket-download-error.test.ts.

/** The friendly page's URL for a browser request, else null. */
export function ticketErrorRedirect(req: Request, bookingId: string | null): URL | null {
  if (!(req.headers.get('accept') ?? '').includes('text/html')) return null
  const url = new URL('/tickets/ticket-error/', req.url)
  if (bookingId) url.searchParams.set('booking', bookingId)
  return url
}
