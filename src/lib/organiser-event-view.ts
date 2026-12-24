// B6 item 5 (23 Dec phone test) - what the organiser's event page offers
// per status. A cancelled event can't be edited, shared or moved to another
// venue (everyone was already released and told); it shows a refund summary
// instead. A draft isn't public yet, so there is no poster to share.
export type OrganiserEventView = {
  showEdit: boolean
  showSharePoster: boolean
  showChooseAnotherVenue: boolean
  showRefundSummary: boolean
}

export function organiserEventView(status: string | null | undefined): OrganiserEventView {
  const cancelled = status === 'CANCELLED'
  return {
    showEdit: !cancelled,
    showSharePoster: !cancelled && status !== 'DRAFT',
    showChooseAnotherVenue: !cancelled,
    showRefundSummary: cancelled,
  }
}

export type CancelledBookingRow = { status: string; totalAmount: number; refundAmount: number | null }
export type RefundSummary = {
  /** Tickets that were cancelled with the event (paid or free). */
  ticketsCancelled: number
  /** Tickets whose money went back, and how much (₹). */
  refunded: { count: number; amount: number }
  /** Refunds still owed (failed, retried hourly), in paise. */
  pending: { count: number; paise: number }
}

export function refundSummary(rows: CancelledBookingRow[], pending: { count: number; paise: number }): RefundSummary {
  const done = rows.filter((r) => r.status === 'REFUNDED')
  return {
    ticketsCancelled: rows.filter((r) => r.status === 'CANCELLED' || r.status === 'REFUNDED').length,
    refunded: { count: done.length, amount: Math.round(done.reduce((s, r) => s + (r.refundAmount ?? 0), 0) * 100) / 100 },
    pending,
  }
}
