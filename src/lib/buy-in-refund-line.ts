// 30 Nov walkthrough follow-up ("buy-in refunded text") - the organiser's
// event page said "Buy-in ₹300 - marked as refunded to the artist" for every
// cancelled Buy-in slot that was not WALLET_CREDITED, including a null
// buyInRefundStatus: a direct-pay slot (the artist paid the organiser by
// UPI/cash, AFA never held the money) where no refund was ever recorded.
// Only an actual status gets a line; null gets none.
// Self-test: scripts/buy-in-refund-line.test.ts.

export type BuyInRefundStatus = 'REFUNDED' | 'WALLET_CREDITED'

/** Which organiserDashboard string describes a cancelled Buy-in slot, or null for no line. */
export function buyInCancelledLineKey(
  status: BuyInRefundStatus | string | null | undefined
): 'buyInRefunded' | 'buyInKeptAsCredit' | null {
  if (status === 'REFUNDED') return 'buyInRefunded'
  if (status === 'WALLET_CREDITED') return 'buyInKeptAsCredit'
  return null
}
