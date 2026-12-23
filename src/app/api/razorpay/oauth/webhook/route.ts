import { NextResponse, after } from 'next/server'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { mapPartnerWebhook, verifyPartnerWebhookSignature, webhookMatchesPayment } from '@/lib/razorpay-oauth-payments'
import { deliverTicket } from '@/lib/ticket-delivery'
import { ensureTicketCode } from '@/lib/assign-ticket-code'
import { venueBookingIdFromWebhook, venueWebhookMatches } from '@/lib/venue-online-pay'
import { applyVenueCapture, markVenueRefundFailed, markVenueRefundProcessed } from '@/lib/venue-online-pay.server'
import { artistWebhookMatches, performanceIdFromWebhook } from '@/lib/artist-online-pay'
import { applyArtistCapture, markArtistRefundFailed, markArtistRefundProcessed } from '@/lib/artist-online-pay.server'
import { applyTicketRefundFailed, applyTicketRefundProcessed } from '@/lib/refund-owed.server'
import { refundCaptureIfVenueLost } from '@/lib/venue-lost-refund.server'

// R2 / GEN-2612-014 part 2 - Razorpay PARTNER webhook for payments taken on
// organisers' connected accounts. Set in the Razorpay Partner dashboard (not
// by code) with the events in PARTNER_WEBHOOK_EVENTS; signed with env
// RAZORPAY_PARTNER_WEBHOOK_SECRET (fails closed when unset). Idempotent:
// every write is guarded by the current status, so replays change nothing.
// Flag RAZORPAY_CONNECT OFF -> 404.
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const raw = await req.text()
  if (!verifyPartnerWebhookSignature(raw, req.headers.get('x-razorpay-signature'))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }
  let evt: unknown
  try {
    evt = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const action = mapPartnerWebhook(evt)

  try {
    if (action.kind === 'revoked') {
      const r = await prisma.organiserRazorpayConnection.updateMany({
        where: { razorpayAccountId: action.accountId, status: { not: 'REVOKED' } },
        data: { status: 'REVOKED', revokedAt: new Date(), accessTokenEnc: null, refreshTokenEnc: null },
      })
      return NextResponse.json({ ok: true, revoked: r.count })
    }
    if (action.kind === 'ignore') return NextResponse.json({ ok: true, ignored: action.reason })

    // R3 / GEN-2612-024 - venue hire paid online into the venue OWNER's
    // account: mapped by notes.venueBookingId (or, for a refund, the stored
    // payment id) + account_id. Ticket payments fall through unchanged.
    const vbId = venueBookingIdFromWebhook(evt)
    const vb = vbId
      ? await prisma.venueBooking.findUnique({ where: { id: vbId }, select: { id: true, onlineOrderId: true, onlineAccountId: true, onlinePaymentId: true } })
      : action.kind === 'refunded' || action.kind === 'refund_failed'
        ? await prisma.venueBooking.findUnique({ where: { onlinePaymentId: action.paymentId }, select: { id: true, onlineOrderId: true, onlineAccountId: true, onlinePaymentId: true } })
        : null
    if (vbId || vb) {
      if (!vb) return NextResponse.json({ ok: true, ignored: 'unknown venue booking' })
      const match = venueWebhookMatches(
        { kind: action.kind, accountId: action.accountId, orderId: action.kind === 'refunded' || action.kind === 'refund_failed' ? null : action.orderId, paymentId: action.paymentId },
        vb,
      )
      if (!match) return NextResponse.json({ ok: true, ignored: 'venue account/order mismatch' })
      if (action.kind === 'captured') {
        const outcome = await applyVenueCapture(vb.id, { paymentId: action.paymentId, amount: action.amount })
        return NextResponse.json({ ok: true, venue: outcome })
      }
      if (action.kind === 'refunded') {
        // R2 fix - also a refund started on the Razorpay dashboard; summed, idempotent per refund id.
        const r = await markVenueRefundProcessed(vb.id, { refundId: action.refundId, amount: action.amount, paymentAmountRefunded: action.paymentAmountRefunded })
        return NextResponse.json({ ok: true, venue: `refund_${r}` })
      }
      if (action.kind === 'refund_failed') {
        await markVenueRefundFailed(vb.id, action.refundId)
        return NextResponse.json({ ok: true, venue: 'refund_failed' })
      }
      // failed: nothing to change - the booking stays waiting; the organiser can retry or pay directly.
      return NextResponse.json({ ok: true, venue: 'failed' })
    }

    // R4 / GEN-2612-025 - artist buy-in / fee paid online into the PAYEE's
    // account (organiser's or artist's): mapped by notes.performanceId (or,
    // for a refund, the stored payment id) + account_id.
    const isRefund = action.kind === 'refunded' || action.kind === 'refund_failed'
    const perfId = performanceIdFromWebhook(evt)
    const perfSelect = { id: true, onlineOrderId: true, onlineAccountId: true, onlinePaymentId: true } as const
    const perf = perfId
      ? await prisma.performance.findUnique({ where: { id: perfId }, select: perfSelect })
      : isRefund
        ? await prisma.performance.findUnique({ where: { onlinePaymentId: action.paymentId }, select: perfSelect })
        : null
    if (perfId || perf) {
      if (!perf) return NextResponse.json({ ok: true, ignored: 'unknown performance' })
      const match = artistWebhookMatches(
        { kind: action.kind, accountId: action.accountId, orderId: isRefund ? null : action.orderId, paymentId: action.paymentId },
        perf,
      )
      if (!match) return NextResponse.json({ ok: true, ignored: 'artist account/order mismatch' })
      if (action.kind === 'captured') {
        return NextResponse.json({ ok: true, artist: await applyArtistCapture(perf.id, { paymentId: action.paymentId, amount: action.amount }) })
      }
      if (action.kind === 'refunded') {
        const r = await markArtistRefundProcessed(perf.id, { refundId: action.refundId, amount: action.amount, paymentAmountRefunded: action.paymentAmountRefunded })
        return NextResponse.json({ ok: true, artist: `refund_${r}` })
      }
      if (action.kind === 'refund_failed') {
        await markArtistRefundFailed(perf.id, action.refundId)
        return NextResponse.json({ ok: true, artist: 'refund_failed' })
      }
      return NextResponse.json({ ok: true, artist: 'failed' })
    }

    const payment = action.kind === 'refunded' || action.kind === 'refund_failed'
      ? await prisma.payment.findUnique({ where: { razorpayPaymentId: action.paymentId } })
      : action.orderId
        ? await prisma.payment.findUnique({ where: { razorpayOrderId: action.orderId } })
        : action.bookingId
          ? await prisma.payment.findUnique({ where: { bookingId: action.bookingId } })
          : null
    // Not ours (or an old platform-account order): acknowledge so Razorpay stops retrying.
    if (!payment || !payment.razorpayAccountId) return NextResponse.json({ ok: true, ignored: 'unknown payment' })
    if (!webhookMatchesPayment({ accountId: action.accountId, orderId: action.kind === 'refunded' || action.kind === 'refund_failed' ? null : action.orderId }, payment)) {
      return NextResponse.json({ ok: true, ignored: 'account/order mismatch' })
    }
    if (action.bookingId && action.bookingId !== payment.bookingId) {
      return NextResponse.json({ ok: true, ignored: 'booking mismatch' })
    }

    if (action.kind === 'captured') {
      if (action.amount !== payment.amount) {
        await prisma.payment.update({ where: { id: payment.id }, data: { status: 'MISMATCH', webhookReceivedAt: new Date(), failureReason: `captured ${action.amount} != order ${payment.amount}` } })
        return NextResponse.json({ ok: true, mismatch: true })
      }
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'WEBHOOK_CONFIRMED', razorpayPaymentId: action.paymentId, webhookReceivedAt: new Date() },
      })
      // B2 (23 Dec) - captured after the event lost its venue: full refund, no ticket.
      if (await refundCaptureIfVenueLost(payment.bookingId)) return NextResponse.json({ ok: true, venueLost: true })
      // Only a still-PENDING booking is confirmed; a booking already
      // cancelled (hold expired) is left for a human to refund.
      const flip = await prisma.booking.updateMany({
        where: { id: payment.bookingId, status: 'PENDING' },
        data: { status: 'CONFIRMED', expiresAt: null },
      })
      if (flip.count > 0) {
        await ensureTicketCode(payment.bookingId)
        after(() => deliverTicket(payment.bookingId))
      } else {
        const b = await prisma.booking.findUnique({ where: { id: payment.bookingId }, select: { status: true } })
        if (b && b.status !== 'CONFIRMED') {
          await prisma.payment.update({ where: { id: payment.id }, data: { status: 'MISMATCH', failureReason: `captured after booking ${b.status}` } })
        }
      }
      return NextResponse.json({ ok: true })
    }

    if (action.kind === 'failed') {
      await prisma.payment.updateMany({
        where: { id: payment.id, status: 'CREATED' },
        data: { status: 'FAILED', failureReason: action.reason, webhookReceivedAt: new Date() },
      })
      return NextResponse.json({ ok: true })
    }

    if (action.kind === 'refund_failed') {
      await applyTicketRefundFailed(payment.id, action.refundId)
      return NextResponse.json({ ok: true })
    }

    // refunded - R2 fix: summed per refund id (also refunds started on the
    // Razorpay dashboard); PROCESSED + booking REFUNDED once refunded >= owed.
    const outcome = await applyTicketRefundProcessed(payment, { refundId: action.refundId, amount: action.amount, paymentAmountRefunded: action.paymentAmountRefunded })
    return NextResponse.json({ ok: true, refund: outcome })
  } catch (err) {
    console.error('[razorpay.oauth.webhook] error:', err)
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }
}
