// B4 part 2 (23 Dec 2026) - the double-refund guard used by the holder's
// refund paths (buyer cancel, venue change, date/time/city change): only the
// request that flips a still-CONFIRMED booking may call Razorpay. A second
// tap (or a retried request) gets false and stops before any refund.
// Self-test: scripts/refund-claim.test.ts.
export type ClaimDb = {
  booking: { updateMany: (a: { where: { id: string; status: 'CONFIRMED' }; data: Record<string, unknown> }) => Promise<{ count: number }> }
}

export async function claimConfirmedBooking(db: ClaimDb, id: string, data: Record<string, unknown>): Promise<boolean> {
  const r = await db.booking.updateMany({ where: { id, status: 'CONFIRMED' }, data })
  return r.count > 0
}
