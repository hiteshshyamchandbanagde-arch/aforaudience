// 23 Dec B2-C2/C4 - what an artist's application + lineup row mean right
// now, for the Find gigs card (artist) and the organiser's application card.
// Pure (no prisma), self-tested in scripts/artist-gig-state.test.ts.
//
//   approvedUnpaid  approved, buy-in still due -> "Approved. Pay ₹X by <date>"
//                   + a button to the payment card; no Share Poster yet
//   confirmed       in the lineup (nothing due, or ₹X paid)
//   withdrew        the artist withdrew -> "You withdrew on <date>"; Apply again works
//   other           any other application state (pending, waitlisted, ...)

export type GigPerformance = {
  id: string
  cancelledAt?: Date | string | null
  cancelledBy?: string | null
  compensationType?: string | null
  buyInAmount?: number | null
  feeAmount?: number | null
  directPayStatus?: string | null
  expiresAt?: Date | string | null
  createdAt?: Date | string | null
}

export type GigState =
  | { kind: 'approvedUnpaid'; performanceId: string; amount: number; dueBy: Date | null }
  | { kind: 'confirmed'; performanceId: string; paidAmount: number | null }
  | { kind: 'withdrew'; at: Date }
  | { kind: 'other' }

/** The artist withdrew (not the organiser, not an expired payment step). */
export function isWithdrawal(p: GigPerformance): boolean {
  return !!p.cancelledAt && p.cancelledBy !== 'ORGANISER' && p.directPayStatus !== 'EXPIRED'
}

const time = (v: Date | string | null | undefined) => (v ? new Date(v).getTime() : 0)

/**
 * `performances` = this artist's rows for this event (any order). The newest
 * active row wins; with none active, the newest withdrawal shows "withdrew".
 */
export function gigState(applicationStatus: string | null | undefined, performances: GigPerformance[]): GigState {
  const rows = [...performances].sort((a, b) => time(b.createdAt) - time(a.createdAt))
  const active = rows.find((p) => !p.cancelledAt)
  if (active && applicationStatus === 'APPROVED') {
    const waiting = active.directPayStatus === 'AWAITING_PAYMENT' || active.directPayStatus === 'PAID_MARKED'
    if (active.compensationType === 'BUY_IN' && waiting && (active.buyInAmount ?? 0) > 0) {
      return { kind: 'approvedUnpaid', performanceId: active.id, amount: active.buyInAmount as number, dueBy: active.expiresAt ? new Date(active.expiresAt) : null }
    }
    const paid = active.compensationType === 'BUY_IN' && active.directPayStatus === 'CONFIRMED' ? active.buyInAmount ?? null : null
    return { kind: 'confirmed', performanceId: active.id, paidAmount: paid }
  }
  if (!active) {
    const w = rows.find(isWithdrawal)
    if (w && applicationStatus === 'APPROVED') return { kind: 'withdrew', at: new Date(w.cancelledAt as Date | string) }
  }
  return { kind: 'other' }
}

/** May the artist apply again? Only after they withdrew from an approved slot. */
export function canReapply(applicationStatus: string | null | undefined, performances: GigPerformance[]): boolean {
  return gigState(applicationStatus, performances).kind === 'withdrew'
}
