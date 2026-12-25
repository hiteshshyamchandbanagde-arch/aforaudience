// Batch 4 C2 item 2 (25 Dec 2026) - the organiser's confirm before a change
// that opens the full refund offer (edit form, and the venue-move confirm).
// Names the tickets AND the artists in the lineup ("3 bookings and 2
// artists", "2 artists" alone, never "0 bookings"), with the most that can
// come back online; when nothing online can come back, no amount and no
// "from your Razorpay account". Copy comes from the dictionary (editEvent).

export type ScheduleRefundConfirmCopy = {
  scheduleRefundBookingOne: string
  scheduleRefundBookings: string
  scheduleRefundArtistOne: string
  scheduleRefundArtists: string
  scheduleRefundAnd: string
  scheduleRefundOfferOnline: string
  scheduleRefundOfferNoOnline: string
}

export type ScheduleRefundPre = { count?: number | null; artists?: number | null; maxAmount?: number | null }

export function scheduleRefundConfirmText(d: ScheduleRefundConfirmCopy, pre: ScheduleRefundPre, formatMoney: (n: number) => string): string {
  const count = Math.max(0, Number(pre.count) || 0)
  const artists = Math.max(0, Number(pre.artists) || 0)
  const amount = Math.max(0, Number(pre.maxAmount) || 0)
  const parts: string[] = []
  if (count > 0) parts.push(count === 1 ? d.scheduleRefundBookingOne : d.scheduleRefundBookings.replace('{n}', String(count)))
  if (artists > 0) parts.push(artists === 1 ? d.scheduleRefundArtistOne : d.scheduleRefundArtists.replace('{n}', String(artists)))
  const who = parts.length === 2 ? d.scheduleRefundAnd.replace('{a}', parts[0]).replace('{b}', parts[1]) : parts[0] ?? d.scheduleRefundBookings.replace('{n}', '0')
  return amount > 0
    ? d.scheduleRefundOfferOnline.replace('{who}', who).replace('{amount}', formatMoney(amount))
    : d.scheduleRefundOfferNoOnline.replace('{who}', who)
}
