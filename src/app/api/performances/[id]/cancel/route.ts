import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { eventStartInstant } from '@/lib/refund-policy'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { cancelConfirmedPerformanceSlot, promoteNextWaitlisted } from '@/lib/performance-direct-pay.server'
import { closeOpenOverlapRequests } from '@/lib/artist-overlap.server'
import { isWaitingDirectPay } from '@/lib/venue-direct-pay'
import { performanceCancelConfirmedData, performanceCancelOutcome, performanceCancelledPushBody, performanceDirection } from '@/lib/performance-direct-pay'
import { REFUND_CHANGED_ERROR, REFUND_CHANGED_REASON, outcomeChanged, refundDueByLabel } from '@/lib/refund-rule'
import { refundArtistPayment } from '@/lib/artist-online-pay.server'
import { artistCancelOutcome, artistWithdrawRefundTerms, artistWithdrewOrganiserPush } from '@/lib/artist-online-pay'
import { publicName } from '@/lib/public-name'
import { lineupLeaveData, lineupLeftOrganiserPush, lineupRefundOffer } from '@/lib/venue-change-refund'
import { formatINR } from '@/lib/money-display'

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000

// FIX-1 (24 Dec 2026): the shared India-time start (it used setHours, the
// server's zone).

// Artist self-cancellation. Consequence rules per Hitesh (23 Jul):
// - Cancelling within 24h of the event is blocked outright, no exception.
// - A cancelled Buy-in slot defaults to REFUNDED (bookkeeping only - no
//   real Buy-in payment collection exists yet, see EPIC C) - "no one
//   will be punished" for cancelling. Never WALLET_CREDITED by default;
//   that's an Organiser-only override afterward (separate endpoint).
// - The freed slot auto-promotes the oldest WAITLISTED application, FCFS
//   - this is what actually closes the loop from the waitlist feature.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  const sessionUserId = (session?.user as { id?: string } | undefined)?.id
  if (!sessionUserId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({ where: { id: sessionUserId } })
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const performance = await prisma.performance.findUnique({
    where: { id },
    include: { artist: { include: { user: { select: { name: true, displayName: true } } } }, event: { include: { organiser: true, venue: { select: { city: true } } } } },
  })
  if (!performance) {
    return NextResponse.json({ error: 'Performance not found' }, { status: 404 })
  }
  if (performance.artist.userId !== user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (performance.cancelledAt) {
    return NextResponse.json({ error: 'Already cancelled' }, { status: 400 })
  }

  // Batch 4 C item 3 (25 Dec) - the organiser changed the date, time, city
  // or venue: while the offer is open the artist may leave with everything
  // back, the 24 h block does not apply and it never counts against them.
  const leaveNow = new Date()
  const venueRows = await prisma.venueBooking.findMany({ where: { eventId: performance.eventId }, select: { status: true, confirmedAt: true, venueId: true } })
  const changeOffer = lineupRefundOffer({ performance, event: performance.event, venueBookings: venueRows, now: leaveNow })
  if (changeOffer.open) {
    const data = lineupLeaveData(performance, leaveNow)
    // One leave per row: the guard on cancelledAt makes a double tap a no-op (refund once).
    const res = await prisma.performance.updateMany({ where: { id, cancelledAt: null }, data })
    if (res.count === 0) return NextResponse.json({ error: 'This slot just changed - refresh and try again.' }, { status: 409 })
    await closeOpenOverlapRequests(prisma, { blockingPerformanceId: performance.id }, leaveNow)
    const autoRefund = !!performance.onlinePaymentId && performance.compensationType === 'BUY_IN'
    if (autoRefund || performance.buyInCarriedFromId) {
      await refundArtistPayment(performance.id, 'schedule_changed', { eventDate: performance.event.date, now: leaveNow }).catch((err: unknown) =>
        console.error('[performance-cancel] schedule-change refund failed (kept owed)', { performanceId: performance.id }, err))
    }
    // The freed slot goes to the waitlist as today (overlap gate inside).
    const promoted = await promoteNextWaitlisted(performance.event)
    const dir = performanceDirection(performance)
    const push = lineupLeftOrganiserPush({
      artistName: publicName(performance.artist.user, 'The artist'),
      eventTitle: performance.event.title,
      amount: dir?.amount ?? 0,
      kind: dir ? (performance.compensationType === 'BUY_IN' ? 'BUY_IN' : 'PAID') : null,
      autoRefund,
      filledFromWaitlist: !!promoted,
      formatMoney: formatINR,
    })
    notifyAfterResponse(async () => {
      await sendPushToUser(performance.event.organiser.userId, { ...push, url: `/dashboard/organiser/events/${performance.eventId}` })
    }, 'performance-left-after-change')
    return NextResponse.json(await prisma.performance.findUnique({ where: { id } }))
  }

  const eventStart = eventStartInstant(performance.event.date, performance.event.startTime)
  if (eventStart.getTime() - Date.now() < TWENTY_FOUR_HOURS_MS) {
    return NextResponse.json(
      { error: 'Cancellations must be made at least 24 hours before the event.' },
      { status: 400 }
    )
  }

  // 12 Nov - a CONFIRMED direct-pay slot: AFA holds none of that money, so
  // never claim buyInRefundStatus REFUNDED. Same outcome as the direct-pay
  // cancelConfirmed action (cancelledBy ARTIST, refund status from the
  // one 7-day rule vs the event date, directPayStatus CANCELLED).
  if (performance.directPayStatus === 'CONFIRMED') {
    const cancelNow = new Date()
    // Item 6 - the popup sends what it showed; if the answer changed since
    // (midnight passed), nothing is cancelled and the popup asks again.
    const body = await req.json().catch(() => ({}))
    const popupAnswer = performance.onlinePaymentId && performance.compensationType === 'BUY_IN'
      ? (artistCancelOutcome({ kind: 'BUY_IN', cancelledBy: 'ARTIST', eventDate: performance.event.date, now: cancelNow }) === 'FULL' ? 'DUE' : 'NO_REFUND')
      : performanceCancelOutcome(performance, performance.event.date, 'ARTIST', cancelNow, { onlineFee: true })
    if (outcomeChanged(body, popupAnswer)) {
      return NextResponse.json({ error: REFUND_CHANGED_ERROR, reason: REFUND_CHANGED_REASON, outcome: popupAnswer }, { status: 409 })
    }
    const data = performanceCancelConfirmedData(performance, performance.event.date, 'ARTIST', cancelNow)
    const { released, promoted } = await cancelConfirmedPerformanceSlot(performance.id, data)
    // Batch 4 B - the artist left this show: open requests it blocked close.
    if (released) await closeOpenOverlapRequests(prisma, { blockingPerformanceId: performance.id }, new Date())
    if (!released) {
      return NextResponse.json({ error: 'This slot just changed - refresh and try again.' }, { status: 409 })
    }
    // R4 / GEN-2612-025 - paid online: refund per the decision table
    // (buy-in: full when >= ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS ahead, else
    // none; fee: none). Failure stays owed (cron retries); never blocks the cancel.
    // B8 - a row carrying an earlier online buy-in goes through the same rule.
    if (performance.onlinePaymentId || performance.buyInCarriedFromId) {
      await refundArtistPayment(performance.id, 'artist_withdrew', { eventDate: performance.event.date, now: cancelNow }).catch((err: unknown) =>
        console.error('[performance-cancel] artist online refund failed (kept owed)', { performanceId: performance.id }, err))
    }
    const amount = performanceDirection(performance)?.amount ?? 0
    // 23 Dec B2-B - a buy-in paid online: the push says the online outcome
    // (same rule as the refund), never the cash/UPI 15-day term.
    const onlineBuyIn = (!!performance.onlinePaymentId || !!performance.buyInCarriedFromId) && performance.compensationType === 'BUY_IN'
    const artistName = publicName(performance.artist.user, 'The artist')
    const push = onlineBuyIn
      ? artistWithdrewOrganiserPush(artistName, performance.event.title, amount, artistWithdrawRefundTerms(performance.event.date, data.cancelledAt).full, !!promoted)
      : {
          title: 'Artist cancelled',
          body: `${promoted ? 'A spot was filled from the waitlist. ' : ''}${performanceCancelledPushBody(
            performance.event.title,
            amount,
            performanceCancelOutcome(performance, performance.event.date, 'ARTIST', data.cancelledAt, { onlineFee: true }),
            refundDueByLabel(data.cancelledAt)
          )}`,
        }
    notifyAfterResponse(async () => {
      await sendPushToUser(performance.event.organiser.userId, { ...push, url: `/dashboard/organiser/events/${performance.eventId}` })
    }, 'performance-cancelled-organiser')
    return NextResponse.json(await prisma.performance.findUnique({ where: { id } }))
  }

  // D3 - a direct-pay slot still waiting on payment: nothing was collected,
  // so no buy-in refund to record; the payment step ends as CANCELLED.
  const directWaiting = isWaitingDirectPay(performance.directPayStatus)
  const isBuyIn = performance.compensationType === 'BUY_IN' && !!performance.buyInAmount && !directWaiting

  // One clock per cancel (part B item 0): the same `now` for the row and its refund.
  const withdrawNow = new Date()
  const cancelled = await prisma.performance.update({
    where: { id },
    data: {
      cancelledAt: withdrawNow,
      // 23 Dec B2-C2 - recorded so "You withdrew on <date>" / Apply again can tell.
      cancelledBy: 'ARTIST',
      ...(isBuyIn && { buyInRefundStatus: 'REFUNDED' }),
      ...(directWaiting && { directPayStatus: 'CANCELLED' }),
    },
  })

  // Batch 4 B - the artist left this show: open requests it blocked close.
  await closeOpenOverlapRequests(prisma, { blockingPerformanceId: performance.id }, withdrawNow)

  // B8 - withdrawing from a carried slot still waiting on the difference:
  // 7+ days before = the earlier online buy-in comes back; under 7 it stays
  // as credit for a later return to this show.
  if (directWaiting && performance.buyInCarriedFromId) {
    await refundArtistPayment(performance.id, 'artist_withdrew', { eventDate: performance.event.date, now: withdrawNow }).catch((err: unknown) =>
      console.error('[performance-cancel] carried buy-in refund failed (kept owed)', { performanceId: performance.id }, err))
  }

  // Auto-promote the oldest waitlisted application for this event, if
  // any - the slot just freed up. Shared with the D3 direct-pay
  // cancel/expiry so every slot release behaves the same.
  const nextWaitlisted = await promoteNextWaitlisted(performance.event)

  notifyAfterResponse(async () => {
    await sendPushToUser(performance.event.organiser.userId, {
      title: 'Artist cancelled',
      body: `${nextWaitlisted ? 'A spot was filled from the waitlist after a' : 'An artist'} cancellation at "${performance.event.title}".`,
      url: `/dashboard/organiser/events/${performance.eventId}`,
    })
  }, 'performance-cancelled-organiser')

  return NextResponse.json(cancelled)
}
