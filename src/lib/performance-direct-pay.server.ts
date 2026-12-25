// D3 - DB side of direct-payment performance fees. Pure rules live in
// performance-direct-pay.ts. The slot release here is the one the artist's
// own cancel (POST /api/performances/[id]/cancel) uses, so a cancelled or
// expired direct-pay slot frees the lineup exactly the same way.
import prisma from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { getPaidBookingsEnabled } from '@/lib/platform-settings'
import { performanceDirectPayCreateData } from '@/lib/performance-direct-pay'
import { lineupPush, ARTIST_PAYMENTS_URL } from '@/lib/approval-push'
import { carryApproval, carryApprovedPush } from '@/lib/buyin-carry'
import { findCarryCredit } from '@/lib/buyin-carry.server'
import { assertNoArtistOverlap, isArtistOverlapError, notifyBookedOverlap } from '@/lib/artist-overlap.server'
import { lineupAgreedSchedule } from '@/lib/schedule-change.server'

/**
 * Promotes the oldest WAITLISTED application for an event into the slot
 * that just freed up (FCFS), on the event's default terms. A PAID/BUY_IN
 * promotion enters the direct-payment step like any other new slot.
 * Returns the promoted application, or null when the waitlist is empty.
 */
export async function promoteNextWaitlisted(event: {
  id: string
  title: string
  defaultCompensationType: 'PAID' | 'FREE' | 'BUY_IN'
  defaultFeeAmount: number | null
  defaultBuyInAmount: number | null
}) {
  // Batch 4 B - an artist with another show at that time (no yes from its
  // organiser) is skipped and keeps their place in the queue; the next one
  // is taken. Runs in cancel paths, so an overlap never throws out of here.
  const queue = await prisma.application.findMany({
    where: { eventId: event.id, status: 'WAITLISTED' },
    orderBy: { createdAt: 'asc' },
    include: { artist: true },
  })
  if (queue.length === 0) return null

  const terms = {
    compensationType: event.defaultCompensationType,
    feeAmount: event.defaultCompensationType === 'PAID' ? event.defaultFeeAmount : null,
    buyInAmount: event.defaultCompensationType === 'BUY_IN' ? event.defaultBuyInAmount : null,
  }
  const direct = performanceDirectPayCreateData(terms, await getPaidBookingsEnabled())
  const now = new Date()
  let nextWaitlisted: (typeof queue)[number] | null = null
  let done: { promotedSlot: Awaited<ReturnType<typeof prisma.performance.create>>; carry: ReturnType<typeof carryApproval>; credit: Awaited<ReturnType<typeof findCarryCredit>> } | null = null
  for (const candidate of queue) {
    // B8 - a promotion is an approval: a buy-in this artist already paid
    // online for this show counts (same transaction as the new row).
    const result = await prisma.$transaction(async (tx) => {
      await assertNoArtistOverlap(tx, candidate.artistId, event.id, now)
      const lineupCount = await tx.performance.count({ where: { eventId: event.id, cancelledAt: null } })
      await tx.application.update({ where: { id: candidate.id }, data: { status: 'APPROVED' } })
      const credit = await findCarryCredit(tx, candidate.artistId, event.id)
      const carry = carryApproval({ compensationType: terms.compensationType, buyInAmount: terms.buyInAmount, credit })
      const promotedSlot = await tx.performance.create({
        data: {
          // Batch 4 C item 3 - what the artist agreed to (start and city).
          ...(await lineupAgreedSchedule(tx, event.id)),
          eventId: event.id,
          artistId: candidate.artistId,
          slot: lineupCount + 1,
          duration: 10,
          // Same fallback-to-event-default as a normal approval.
          ...terms,
          ...direct,
          ...(carry.mode !== 'none' ? carry.data : {}),
        },
      })
      return { promotedSlot, carry, credit }
    }).catch((err: unknown) => {
      if (isArtistOverlapError(err)) return null
      throw err
    })
    if (result) {
      nextWaitlisted = candidate
      done = result
      break
    }
  }
  if (!nextWaitlisted || !done) return null
  const { promotedSlot, carry, credit } = done
  const promoted = nextWaitlisted

  notifyAfterResponse(async () => {
    if (carry.mode !== 'none' && credit) {
      const due = carry.mode === 'difference' ? carry.duePaise : 0
      await sendPushToUser(promoted.artist.userId, { ...carryApprovedPush(event.title, credit.creditPaise, credit.paidAt, due), url: due > 0 ? ARTIST_PAYMENTS_URL : '/dashboard/artist/events' })
      return
    }
    // 23 Dec B2-C1 - a buy-in due: "Pay ₹X by <date, time>" to the payment card.
    await sendPushToUser(promoted.artist.userId, lineupPush(event.title, promotedSlot, `A spot opened up at "${event.title}" - you've been promoted from the waitlist.`))
  }, 'waitlist-promoted')
  // Batch 4 B2 item 1 - other open applications at the same time: one push, after the response.
  notifyBookedOverlap(prisma, sendPushToUser, notifyAfterResponse, promoted.artist.userId, promoted.artistId, event.id)

  return promoted
}

/**
 * Expires every waiting (AWAITING_PAYMENT / PAID_MARKED) direct-pay
 * performance whose 48 h window has passed, optionally scoped by `where`.
 * Expired = the slot is released (cancelledAt set, waitlist promoted) with
 * directPayStatus EXPIRED. Shared by the lazy check and the 15-min cron.
 * Returns how many performances expired.
 */
export async function expireDirectPayPerformances(
  where: Prisma.PerformanceWhereInput = {},
  now: Date = new Date(),
  take?: number
): Promise<number> {
  const due = await prisma.performance.findMany({
    where: {
      ...where,
      cancelledAt: null,
      directPayStatus: { in: ['AWAITING_PAYMENT', 'PAID_MARKED'] },
      expiresAt: { lt: now },
    },
    select: { id: true, directPayStatus: true },
    // Batch 3 item 3 - the cron passes a cap so one run stays small.
    ...(take ? { take, orderBy: { expiresAt: 'asc' as const } } : {}),
  })
  let count = 0
  for (const p of due) {
    if (await releaseDirectPaySlot(p.id, p.directPayStatus as 'AWAITING_PAYMENT' | 'PAID_MARKED', 'EXPIRED', now)) count++
  }
  return count
}

/**
 * Ends a waiting direct-pay performance (CANCELLED by a party, or EXPIRED)
 * and releases its lineup slot. Guarded on the step we read, so a race moves
 * it once. Nothing was collected, so no buy-in refund status is recorded.
 * Returns false when the row had already moved on.
 */
export async function releaseDirectPaySlot(
  id: string,
  from: 'AWAITING_PAYMENT' | 'PAID_MARKED',
  to: 'CANCELLED' | 'EXPIRED',
  now: Date = new Date()
): Promise<boolean> {
  const res = await prisma.performance.updateMany({
    where: { id, cancelledAt: null, directPayStatus: from },
    data: { cancelledAt: now, directPayStatus: to },
  })
  if (res.count === 0) return false
  await promoteAfterRelease(id)
  return true
}

/**
 * 12 Nov - cancels a CONFIRMED direct-pay performance with the outcome from
 * performanceCancelConfirmedData (cancelledAt/cancelledBy/CANCELLED/refund
 * status) and releases the lineup slot the same way. Guarded on CONFIRMED
 * and not yet cancelled, so a race moves it once. Shared by the direct-pay
 * cancelConfirmed action and the artist's own /cancel.
 * released: false when the row had already moved on.
 */
export async function cancelConfirmedPerformanceSlot(
  id: string,
  data: Pick<
    Prisma.PerformanceUpdateManyMutationInput,
    'cancelledAt' | 'cancelledBy' | 'directPayStatus' | 'directRefundStatus'
  >
): Promise<{ released: boolean; promoted: Awaited<ReturnType<typeof promoteNextWaitlisted>> }> {
  const res = await prisma.performance.updateMany({
    where: { id, cancelledAt: null, directPayStatus: 'CONFIRMED' },
    data,
  })
  if (res.count === 0) return { released: false, promoted: null }
  return { released: true, promoted: await promoteAfterRelease(id) }
}

async function promoteAfterRelease(id: string) {
  const p = await prisma.performance.findUnique({
    where: { id },
    select: {
      event: {
        select: { id: true, title: true, defaultCompensationType: true, defaultFeeAmount: true, defaultBuyInAmount: true },
      },
    },
  })
  return p ? promoteNextWaitlisted(p.event) : null
}
