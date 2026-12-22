import { NextResponse, after } from 'next/server'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { mapPartnerWebhook, verifyPartnerWebhookSignature, webhookMatchesPayment } from '@/lib/razorpay-oauth-payments'
import { deliverTicket } from '@/lib/ticket-delivery'
import { ensureTicketCode } from '@/lib/assign-ticket-code'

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

    const payment = action.kind === 'refunded'
      ? await prisma.payment.findUnique({ where: { razorpayPaymentId: action.paymentId } })
      : action.orderId
        ? await prisma.payment.findUnique({ where: { razorpayOrderId: action.orderId } })
        : action.bookingId
          ? await prisma.payment.findUnique({ where: { bookingId: action.bookingId } })
          : null
    // Not ours (or an old platform-account order): acknowledge so Razorpay stops retrying.
    if (!payment || !payment.razorpayAccountId) return NextResponse.json({ ok: true, ignored: 'unknown payment' })
    if (!webhookMatchesPayment({ accountId: action.accountId, orderId: action.kind === 'refunded' ? null : action.orderId }, payment)) {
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

    // refunded
    await prisma.payment.update({
      where: { id: payment.id },
      data: { refundStatus: 'PROCESSED', refundedPaise: action.amount },
    })
    await prisma.booking.updateMany({
      where: { id: payment.bookingId, razorpayRefundId: null },
      data: { razorpayRefundId: action.refundId },
    })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[razorpay.oauth.webhook] error:', err)
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }
}
