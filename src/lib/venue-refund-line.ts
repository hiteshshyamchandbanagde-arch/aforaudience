// B9-14 (23 Dec 2026) - the venue card of a cancelled, paid booking says
// what happened to the money: "₹7,000 refunded on 23 Dec" or
// "₹7,000 refund in progress". Pure, tested in scripts/venue-refund-line.test.ts.

export type VenueRefundRow = {
  status: string
  amount: number
  directRefundStatus?: string | null
  refundReceivedAt?: Date | string | null
  cancelledAt?: Date | string | null
  onlinePaymentId?: string | null
  onlineAmountPaise?: number | null
  onlineRefundStatus?: string | null
  onlineRefundedPaise?: number | null
  onlineRefundOwedPaise?: number | null
  onlineRefundLastTriedAt?: Date | string | null
}

export type VenueRefundState =
  | { kind: 'refunded'; amount: number; at: Date | null }
  | { kind: 'inProgress'; amount: number }

/** null = nothing to say (not cancelled, nothing paid, or refund "as agreed"). */
export function venueRefundState(b: VenueRefundRow | null | undefined): VenueRefundState | null {
  if (!b || (b.status !== 'CANCELLED' && b.status !== 'REFUNDED')) return null
  if (b.onlineRefundStatus) {
    const paise = b.onlineRefundedPaise ?? b.onlineRefundOwedPaise ?? b.onlineAmountPaise ?? Math.round(b.amount * 100)
    const amount = paise / 100
    if (b.onlineRefundStatus === 'PROCESSED') {
      const at = b.onlineRefundLastTriedAt ?? b.cancelledAt ?? null
      return { kind: 'refunded', amount, at: at ? new Date(at) : null }
    }
    return { kind: 'inProgress', amount }
  }
  if (b.directRefundStatus === 'RECEIVED') return { kind: 'refunded', amount: b.amount, at: b.refundReceivedAt ? new Date(b.refundReceivedAt) : null }
  if (b.directRefundStatus === 'DUE') return { kind: 'inProgress', amount: b.amount }
  return null
}
