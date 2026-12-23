// 23 Dec B2-C1 - the push an artist gets when they are put in a lineup.
// Pure (no prisma) so it is self-tested in scripts/approval-push.test.ts.
//
// A buy-in still due: "You're approved for <event>. Pay ₹X by <date, time>
// to confirm your spot." and it opens the artist payment card (anchor on
// the artist Overview), not Find gigs. "You're in the lineup!" only once
// nothing is due (FREE, a fee the organiser pays, or no direct-pay step).
import { formatDate } from '@/lib/format-date'
import { formatINR } from '@/lib/money-display'

/** Anchor of the artist payment card (PerformanceDirectPay side ARTIST) on /dashboard/artist. */
export const ARTIST_PAYMENTS_ANCHOR = 'artist-payments'
export const ARTIST_PAYMENTS_URL = `/dashboard/artist#${ARTIST_PAYMENTS_ANCHOR}`

export type LineupPushSlot = {
  compensationType?: string | null
  buyInAmount?: number | null
  directPayStatus?: string | null
  expiresAt?: Date | string | null
}

/** A buy-in the artist still has to pay (direct-pay step waiting). */
export function buyInDue(p: LineupPushSlot): { amount: number; dueBy: Date | null } | null {
  if (p.compensationType !== 'BUY_IN') return null
  if (typeof p.buyInAmount !== 'number' || !(p.buyInAmount > 0)) return null
  if (p.directPayStatus !== 'AWAITING_PAYMENT') return null
  return { amount: p.buyInAmount, dueBy: p.expiresAt ? new Date(p.expiresAt) : null }
}

/**
 * `inLineupBody` = today's "in the lineup" body for this path (approved /
 * auto-approved / promoted from the waitlist), used when nothing is due.
 */
export function lineupPush(eventTitle: string, slot: LineupPushSlot | null, inLineupBody: string): { title: string; body: string; url: string } {
  const due = slot ? buyInDue(slot) : null
  if (due) {
    const by = due.dueBy ? ` by ${formatDate(due.dueBy, 'dateTime', 'en')}` : ''
    return {
      title: `You're approved for ${eventTitle}`,
      body: `You're approved for "${eventTitle}". Pay ${formatINR(due.amount)}${by} to confirm your spot.`,
      url: ARTIST_PAYMENTS_URL,
    }
  }
  return { title: "You're in the lineup!", body: inLineupBody, url: '/dashboard/artist/events' }
}
