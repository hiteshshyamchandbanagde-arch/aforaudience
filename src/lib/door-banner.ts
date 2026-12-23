// B7 (23 Dec evening phone test) - the door screen's scan banner.
// Pure (no Prisma, no React) so scripts/door-banner.test.ts checks it.
//
// Item 1: every coloured banner (green and red) uses white text; the old
// near-black text on dark green was unreadable. The pair is checked for
// WCAG AA (4.5:1) against the token values in globals.css.
// Item 2: a PAY_AT_ENTRY booking (paymentMethod AT_ENTRY) tells the door
// how much to collect - see the B7 FIX-1 block below. Nothing for a
// booking paid online or free.

/** Background and text token of each coloured banner. */
export const DOOR_BANNER_COLORS = {
  ok: { bg: '--afa-forest', fg: '--afa-white' },
  fail: { bg: '--afa-error', fg: '--afa-white' },
} as const

export function doorBannerStyle(ok: boolean): { background: string; color: string } {
  const c = ok ? DOOR_BANNER_COLORS.ok : DOOR_BANNER_COLORS.fail
  return { background: `var(${c.bg})`, color: `var(${c.fg})` }
}

// B7 FIX-1 (Hitesh, 23 Dec) - replaces item 2's default: the FIRST person
// in on a pay-at-entry booking, buyer or guest, pays for ALL seats (see
// door-entry-payment.ts). Before that the server answers PAYMENT_DUE and
// nobody is in; after it, everyone else sees "Already paid ₹1,000 at 20:49".

export type DoorPayment = { kind: 'alreadyPaid'; amount: number; at: Date | string } | null

/** The banner payment for a person let in, from the server's EntryPayStep. */
export function doorPayment(
  step: { kind: 'none' } | { kind: 'due'; amount: number } | { kind: 'record'; amount: number } | { kind: 'alreadyPaid'; amount: number; at: Date | string | null },
  now: Date = new Date(),
): DoorPayment {
  if (step.kind === 'record') return { kind: 'alreadyPaid', amount: step.amount, at: now }
  if (step.kind === 'alreadyPaid') return { kind: 'alreadyPaid', amount: step.amount, at: step.at ?? now }
  return null
}

/** "₹1,000" - whole rupees, Indian grouping. */
function rupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`
}

/** "20:49" in IST. */
function istTime(at: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date(at))
}

/** The banner line for a DoorPayment, from the locale's templates. */
export function doorPaymentLine(p: DoorPayment, copy: { alreadyPaidAt: string }): string | null {
  if (!p) return null
  return copy.alreadyPaidAt.replace('{amount}', rupees(p.amount)).replace('{time}', istTime(p.at))
}

/** "Collect ₹1,000 for all 2 seats" - the PAYMENT_DUE prompt. */
export function collectForAllLine(amount: number, seats: number, copy: { collectForAll: string }): string {
  return copy.collectForAll.replace('{amount}', rupees(amount)).replace('{n}', String(seats))
}

/** "Admit 2" - the banner's largest line. */
export function admitLine(admit: number | undefined, copy: { admitN: string }): string | null {
  if (!admit || admit < 1) return null
  return copy.admitN.replace('{n}', String(admit))
}
