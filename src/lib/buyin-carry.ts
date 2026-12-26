// B8 (23 Dec 2026) - a buy-in already paid online counts when the artist
// comes back to the SAME show. Pure rules only (no prisma) so they are
// self-tested in scripts/buyin-carry.test.ts; the DB side is in
// artist-online-pay.server.ts (credit lookup, approval, chain refunds).
//
// Decision (Hitesh, 23 Dec): the first payment counts, but only if a slot is
// available (normal capacity rule, unchanged; a credit never reserves a place
// or jumps the queue) and only once the organiser approves.
//
// Performance.buyInCarriedFromId = the cancelled row whose payment this row
// uses. Unique, so a payment is used once. A third return points at the
// second row (a chain); the money sits on the rows that were paid online.
import { artistWithdrawRefundTerms, type ArtistRefundTrigger } from '@/lib/artist-online-pay'

/** A Performance row of ONE artist for ONE event, as the carry rules read it. */
export type CarryRow = {
  id: string
  createdAt: Date | string
  cancelledAt: Date | string | null
  cancelledBy: string | null
  compensationType?: string | null
  onlinePaymentId: string | null
  onlineAmountPaise: number | null
  onlinePaidAt?: Date | string | null
  onlineRefundStatus: string | null
  onlineRefundOwedPaise?: number | null
  buyInCarriedFromId: string | null
}

/** The fields a chain walk reads (lineup rows of one event). */
export type ChainRow = Pick<CarryRow, 'id' | 'buyInCarriedFromId' | 'onlinePaymentId' | 'onlineAmountPaise' | 'onlineRefundStatus'> & { onlineRefundOwedPaise?: number | null }

export type CarryCredit = {
  /** The cancelled row the new row points at (buyInCarriedFromId). */
  sourceId: string
  /** Online money held for this artist and show, not refunded (paise). */
  creditPaise: number
  /** When it was first paid (for "paid 23 Dec"). */
  paidAt: Date | null
}

const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0)

/** Paid online, money still held (no refund pending, failed, owed or done). */
function holdsMoney(r: ChainRow): boolean {
  return !!r.onlinePaymentId && (r.onlineAmountPaise ?? 0) > 0 && !r.onlineRefundStatus && !(r.onlineRefundOwedPaise && r.onlineRefundOwedPaise > 0)
}

/**
 * The rows of a chain, newest first, starting at `startId` and following
 * buyInCarriedFromId. Stops on a missing link or a loop.
 */
export function carryChain<R extends ChainRow>(rows: R[], startId: string): R[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const out: R[] = []
  const seen = new Set<string>()
  let cur = byId.get(startId)
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    out.push(cur)
    cur = cur.buyInCarriedFromId ? byId.get(cur.buyInCarriedFromId) : undefined
  }
  return out
}

/**
 * Rule 1 - the credit an artist brings back to this show, or null.
 * = the online buy-in held on this artist's LATEST cancelled row for the
 * same event (plus what that row itself carried), only when that row was
 * cancelled by the artist, is not refunded / owed / pending / failed and is
 * not already carried by another row. Cash/UPI records never count.
 * `rows` = every Performance row of this artist for this event.
 */
export function carryCredit(rows: CarryRow[]): CarryCredit | null {
  if (rows.some((r) => !r.cancelledAt)) return null // an active slot: nothing to carry into
  const cancelled = rows.filter((r) => r.cancelledAt).sort((a, b) => t(b.cancelledAt) - t(a.cancelledAt) || t(b.createdAt) - t(a.createdAt))
  const latest = cancelled[0]
  if (!latest) return null
  // Withdrawn by the artist, or a carried row that ended without the artist
  // paying anything on it (difference expired): the earlier money still counts.
  const unpaidCarry = !!latest.buyInCarriedFromId && !latest.onlinePaymentId && latest.cancelledBy !== 'ORGANISER'
  if (latest.cancelledBy !== 'ARTIST' && !unpaidCarry) return null
  if (latest.compensationType && latest.compensationType !== 'BUY_IN') return null
  if (latest.onlineRefundStatus || (latest.onlineRefundOwedPaise ?? 0) > 0) return null
  if (rows.some((r) => r.buyInCarriedFromId === latest.id)) return null
  const chain = carryChain(rows, latest.id)
  let creditPaise = 0
  let paidAt: Date | null = null
  for (const r of chain) {
    if (!holdsMoney(r)) continue
    creditPaise += r.onlineAmountPaise as number
    const at = r.onlinePaidAt ? new Date(r.onlinePaidAt) : null
    if (at && (!paidAt || at < paidAt)) paidAt = at
  }
  if (creditPaise <= 0) return null
  return { sourceId: latest.id, creditPaise, paidAt }
}

export type CarryApproval =
  | { mode: 'none' }
  | { mode: 'covered'; sourceId: string; creditPaise: number; data: { buyInCarriedFromId: string; paymentMethod: 'DIRECT'; directPayStatus: 'CONFIRMED'; confirmedAt: Date; expiresAt: null } }
  | { mode: 'difference'; sourceId: string; creditPaise: number; duePaise: number; data: { buyInCarriedFromId: string } }

/**
 * Rule 3 - what approval does with a credit (called inside the transaction
 * that checks capacity). Only a BUY_IN slot uses a credit.
 *   credit >= price -> CONFIRMED at once, no payment step, no expiry.
 *   credit <  price -> the artist pays only the difference (same expiry,
 *                      the normal direct-pay create data stays).
 *   credit >  price -> confirmed, no money back.
 */
export function carryApproval(p: { compensationType: string | null | undefined; buyInAmount: number | null | undefined; credit: CarryCredit | null; now?: Date }): CarryApproval {
  const c = p.credit
  if (!c || p.compensationType !== 'BUY_IN' || !p.buyInAmount || p.buyInAmount <= 0) return { mode: 'none' }
  const pricePaise = Math.round(p.buyInAmount * 100)
  if (c.creditPaise >= pricePaise) {
    return {
      mode: 'covered', sourceId: c.sourceId, creditPaise: c.creditPaise,
      data: { buyInCarriedFromId: c.sourceId, paymentMethod: 'DIRECT', directPayStatus: 'CONFIRMED', confirmedAt: p.now ?? new Date(), expiresAt: null },
    }
  }
  return { mode: 'difference', sourceId: c.sourceId, creditPaise: c.creditPaise, duePaise: pricePaise - c.creditPaise, data: { buyInCarriedFromId: c.sourceId } }
}

/** What is still due on a row (paise): price minus what it carries, never below 0. */
export function carryDuePaise(pricePaise: number, carriedPaise: number | null | undefined): number {
  return Math.max(0, pricePaise - Math.max(0, carriedPaise ?? 0))
}

/**
 * Rule 5 - does this trigger on a row that CARRIES money refund the money
 * it carries (the earlier rows' payments)?
 *   event cancelled / organiser removed the artist -> yes, in full
 *     (but not when this row was itself withdrawn by the artist earlier:
 *     that withdrawal's outcome stands, same as with no carry);
 *   artist withdrew 7+ IST days before -> yes; under 7 -> no (credit remains);
 *   a late capture / slot conflict -> only this row's own payment, never the chain.
 */
export function carryRefundQualifies(p: { trigger: ArtistRefundTrigger; cancelledBy?: string | null; eventDate?: Date | string | number | null; now?: Date | string | number }): boolean {
  if (p.trigger === 'captured_after_cancel' || p.trigger === 'slot_conflict') return false
  if (p.trigger === 'event_cancelled') return p.cancelledBy !== 'ARTIST'
  if (p.trigger === 'organiser_cancelled') return true
  // Batch 4 C - left inside the schedule-change offer: the chain comes back in full (each payment once).
  if (p.trigger === 'schedule_changed') return true
  return artistWithdrawRefundTerms(p.eventDate, p.now ?? Date.now()).full
}

/**
 * Rule 5/6 - the earlier rows whose payments a qualifying refund on `rowId`
 * gives back: every row behind it in the chain still holding money. Each is
 * refunded to its own Razorpay payment, once (the server claims each row's
 * onlineRefundStatus null -> PENDING before calling Razorpay).
 */
export function carryRefundTargets(rows: ChainRow[], rowId: string): string[] {
  return carryChain(rows, rowId).slice(1).filter(holdsMoney).map((r) => r.id)
}

/** Rule 8 - online money counted once: each payment sits on exactly one row; carried credit adds nothing. */
export function heldOnlinePaise(rows: ChainRow[]): number {
  return rows.reduce((s, r) => s + (r.onlinePaymentId && !r.onlineRefundStatus ? r.onlineAmountPaise ?? 0 : 0), 0)
}

// ---------------------------------------------------------------------------
// Rule 7 - texts (English; the screens use the locale keys with these values)
// ---------------------------------------------------------------------------

/** "23 Dec" in India time. */
export function carryDayLabel(d: Date | string | null | undefined): string {
  if (!d) return ''
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(d))
}

const rupees = (paise: number) => `₹${Math.round(paise) % 100 === 0 ? (paise / 100).toLocaleString('en-IN') : (paise / 100).toFixed(2)}`

/** Artist, before applying again. */
export function carryApplyNotice(creditPaise: number): string {
  return `You already paid ${rupees(creditPaise)} for this show. If you're approved, it counts and you won't pay again.`
}

/** Push to the artist after an approval that used the credit. */
export function carryApprovedPush(eventTitle: string, creditPaise: number, paidAt: Date | string | null, duePaise = 0): { title: string; body: string } {
  const from = paidAt ? ` from ${carryDayLabel(paidAt)}` : ''
  if (duePaise > 0) {
    return { title: `You're approved for ${eventTitle}`, body: `You're approved for "${eventTitle}". Your ${rupees(creditPaise)}${from} counts - pay the remaining ${rupees(duePaise)} to confirm your spot.` }
  }
  return { title: "You're in the lineup!", body: `You're in the lineup. Your ${rupees(creditPaise)}${from} counts.` }
}

/** Artist card line for a slot covered by a carried payment. */
export function carryCardLine(creditPaise: number, paidAt: Date | string | null): string {
  return `Buy-in ${rupees(creditPaise)}${paidAt ? `, paid ${carryDayLabel(paidAt)}` : ''}`
}

/** Organiser, on the application. */
export function carryOrganiserLine(creditPaise: number, paidAt: Date | string | null): string {
  return `Already paid ${rupees(creditPaise)}${paidAt ? ` on ${carryDayLabel(paidAt)}` : ''}`
}

/**
 * Rule 8 - the artist's recorded buy-in spend (rupees), each payment once:
 * a row whose payment another row carries is not counted again (the later
 * row's agreed buy-in already stands for it).
 */
export function buyInSpendRupees(rows: { id: string; compensationType?: string | null; buyInAmount?: number | null; buyInCarriedFromId?: string | null }[]): number {
  const carried = new Set(rows.map((r) => r.buyInCarriedFromId).filter(Boolean) as string[])
  return rows.filter((r) => r.compensationType === 'BUY_IN' && !carried.has(r.id)).reduce((n, r) => n + (r.buyInAmount || 0), 0)
}
