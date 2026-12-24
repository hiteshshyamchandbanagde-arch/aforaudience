// B7 FIX-1 (Hitesh, 23 Dec) - pay at the door: the FIRST person to enter
// on a pay-at-entry booking, buyer or guest, pays for ALL its seats, so a
// guest never gets in unpaid while the buyer never turns up.
// Pure (no Prisma, no React) so scripts/door-entry-payment.test.ts checks it.
//
// Order at the door (routes): not the show day, not found, wrong event,
// cancelled, already in, full -> refused FIRST (never ask for money from
// someone who will be refused). Only then this step:
//   - not AT_ENTRY, or amount 0           -> 'none' (free / online: no change)
//   - already paid                        -> 'alreadyPaid' (let in, show when)
//   - not paid, door did not confirm      -> 'due' (nobody is checked in)
//   - not paid, door sent entryPaid: true -> 'record' (set entryPaidAt + check in)
// "Already paid" also covers old rows: a booking whose buyer or any guest
// was checked in before this change counts as paid.

export type EntryPayBooking = {
  paymentMethod: string | null | undefined
  totalAmount: number | null | undefined
  entryPaidAt: Date | string | null | undefined
  checkedInAt: Date | string | null | undefined
}

export type EntryPayStep =
  | { kind: 'none' }
  | { kind: 'due'; amount: number }
  | { kind: 'record'; amount: number }
  | { kind: 'alreadyPaid'; amount: number; at: Date | string | null }

export const PAYMENT_DUE = 'PAYMENT_DUE'

/** Amount due at the door for this booking, or 0 when nothing is collected there. */
export function entryAmount(b: Pick<EntryPayBooking, 'paymentMethod' | 'totalAmount'>): number {
  const amount = Number(b.totalAmount) || 0
  return b.paymentMethod === 'AT_ENTRY' && amount > 0 ? amount : 0
}

/** Paid at the door: recorded, or (old rows) somebody on it already entered. */
export function entryPaid(b: EntryPayBooking, guestsIn: number): boolean {
  return !!b.entryPaidAt || !!b.checkedInAt || guestsIn > 0
}

/** When it was paid, for "Already paid ₹1,000 at 20:49". */
export function entryPaidTime(b: EntryPayBooking, guestInTimes: (Date | string | null)[] = []): Date | string | null {
  if (b.entryPaidAt) return b.entryPaidAt
  const times = [b.checkedInAt, ...guestInTimes].filter(Boolean).map((t) => new Date(t as Date | string).getTime())
  return times.length ? new Date(Math.min(...times)) : null
}

export function entryPayStep(
  b: EntryPayBooking,
  p: { guestsIn: number; guestInTimes?: (Date | string | null)[]; confirmPaid: boolean },
): EntryPayStep {
  const amount = entryAmount(b)
  if (!amount) return { kind: 'none' }
  if (entryPaid(b, p.guestsIn)) return { kind: 'alreadyPaid', amount, at: entryPaidTime(b, p.guestInTimes) }
  return p.confirmPaid ? { kind: 'record', amount } : { kind: 'due', amount }
}

/** Rule 8: the buyer cannot cancel online once the door has been used. */
export const USED_AT_DOOR_MESSAGE = 'Already used at the door.'
export function cancelBlockedAtDoor(b: { entryPaidAt?: Date | string | null; checkedInAt?: Date | string | null }, guestsIn: number): string | null {
  return b.entryPaidAt || b.checkedInAt || guestsIn > 0 ? USED_AT_DOOR_MESSAGE : null
}

/**
 * Batch 2 (24 Dec 2026) - the same rule for My Tickets: paid at the door,
 * the buyer in, or any accepted guest in. The card then shows no "Cancel
 * ticket" and no refund offer, because PATCH /api/bookings/[id] refuses them.
 */
export function bookingUsedAtDoor(b: {
  entryPaidAt?: Date | string | null
  checkedInAt?: Date | string | null
  companionTags?: { status: string; checkedInAt?: Date | string | null }[] | null
}): boolean {
  const guestsIn = (b.companionTags ?? []).filter((t) => t.status === 'ACCEPTED' && t.checkedInAt).length
  return cancelBlockedAtDoor(b, guestsIn) !== null
}

/** "₹1,000" - whole rupees, Indian grouping. */
export function rupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`
}

/** Rule 9 note on guest card, guest PDF, accept question and buyer ticket. */
export function dueAtDoorNote(
  b: Pick<EntryPayBooking, 'paymentMethod' | 'totalAmount'>,
  seats: number,
  template = '{amount} for {n} seats is due at the door. Whoever enters first pays for everyone.',
): string | null {
  const amount = entryAmount(b)
  if (!amount) return null
  return template.replace('{amount}', rupees(amount)).replace('{n}', String(seats))
}

/** Rule 9 data for a guest/buyer card: what is still due at the door, or null. */
export function dueAtDoor(b: Pick<EntryPayBooking, 'paymentMethod' | 'totalAmount' | 'entryPaidAt'>, seats: number): { amount: number; seats: number } | null {
  const amount = entryAmount(b)
  if (!amount || b.entryPaidAt) return null
  return { amount, seats }
}
