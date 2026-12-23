import { NextResponse, after } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { verifyPaymentSignature } from '@/lib/razorpay'
import { verifyOAuthPaymentSignature } from '@/lib/razorpay-oauth-payments'
import { checkOAuthCapture } from '@/lib/razorpay-oauth-payments.server'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { refundCaptureIfVenueLost } from '@/lib/venue-lost-refund.server'
import { venueLostBody } from '@/lib/venue-lost'
import { deliverTicket } from '@/lib/ticket-delivery'
import { ensureTicketCode } from '@/lib/assign-ticket-code'

// POST /api/bookings/[id]/confirm
//
// Called by the checkout page immediately after Razorpay Checkout's
// success callback fires. Body:
//   {
//     razorpay_order_id:   string,
//     razorpay_payment_id: string,
//     razorpay_signature:  string,
//   }
//
// What it does:
//   1. Verifies HMAC signature (the only thing that proves Razorpay
//      actually authorized this payment — without this check, anyone
//      could POST a fake success callback and get a free ticket).
//   2. Checks the order_id in the request matches the Payment row's
//      stored razorpayOrderId — prevents mixing up bookings.
//   3. Transitions Booking PENDING → CONFIRMED and Payment CREATED →
//      VERIFIED. Idempotent: safe to call multiple times; second call
//      just returns the current state.
//   4. Handles the "webhook got here first" race — if Payment is
//      already WEBHOOK_CONFIRMED (server-to-server webhook processed
//      before the browser callback ran), we accept and no-op.
//   5. Handles the "already failed" case — if the webhook reported
//      failure, we don't upgrade to VERIFIED just because the browser
//      says success. That would be a MISMATCH.
//
// Deliberately does NOT trigger PDF/SMS/email — those slot in at
// Checkpoint 3, wired to the CONFIRMED transition once we have real
// user-facing outputs to send. For now, confirmation is DB-only.
//
// S1a (8 Nov) - deliberately NOT blocked by the "paid bookings" switch.
// This route only settles a payment Razorpay has already taken (same as
// verify/webhook/refund). New paid orders are refused upstream in
// createRazorpayOrder and POST /api/bookings, so no new payment can reach
// here while the switch is off; blocking it would strand a captured
// payment (money taken, no ticket) if the switch is turned off mid-checkout.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: bookingId } = await params

    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const user = await prisma.user.findUnique({
      where: { id: (session.user as any).id },
    })
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    let body: any
    try {
      body = await req.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const orderId =
      typeof body?.razorpay_order_id === 'string' ? body.razorpay_order_id : ''
    const paymentId =
      typeof body?.razorpay_payment_id === 'string'
        ? body.razorpay_payment_id
        : ''
    const signature =
      typeof body?.razorpay_signature === 'string' ? body.razorpay_signature : ''

    if (!orderId || !paymentId || !signature) {
      return NextResponse.json(
        {
          error:
            'Missing razorpay_order_id, razorpay_payment_id, or razorpay_signature',
        },
        { status: 400 }
      )
    }

    // Load booking + payment. Do this before signature verification so
    // we can bind the check to a real booking; also lets us short-circuit
    // when there's nothing to confirm.
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { payment: true, event: { select: { organiserId: true } } },
    })
    if (!booking) {
      return NextResponse.json(
        { error: 'Booking not found' },
        { status: 404 }
      )
    }
    if (booking.userId !== user.id && user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (!booking.payment) {
      return NextResponse.json(
        { error: 'No payment order attached to this booking' },
        { status: 400 }
      )
    }

    // The order_id the browser sent must match the one we created when
    // the booking was reserved. Otherwise the browser could be confirming
    // a different booking's payment against this booking (accidentally
    // via a stale tab, or maliciously).
    if (booking.payment.razorpayOrderId !== orderId) {
      return NextResponse.json(
        { error: 'Payment order ID mismatch' },
        { status: 400 }
      )
    }

    // Idempotency: if we've already fully confirmed via webhook, don't
    // downgrade. Just tell the client all is well.
    if (
      booking.status === 'CONFIRMED' &&
      (booking.payment.status === 'VERIFIED' ||
        booking.payment.status === 'WEBHOOK_CONFIRMED')
    ) {
      return NextResponse.json({
        ok: true,
        alreadyConfirmed: true,
        booking: { id: booking.id, status: booking.status },
      })
    }

    // If webhook already marked FAILED, browser saying success is a
    // MISMATCH — don't quietly overwrite.
    if (booking.payment.status === 'FAILED') {
      await prisma.payment.update({
        where: { bookingId: booking.id },
        data: { status: 'MISMATCH' },
      })
      return NextResponse.json(
        {
          error:
            'This payment was reported as failed by our payment provider. If you were charged, our team will resolve this — please contact support.',
        },
        { status: 409 }
      )
    }

    // Now the actual security check.
    // R2 / GEN-2612-014 - order on the organiser's connected account: the
    // signature is keyed with the OAuth client secret, and the booking is
    // CONFIRMED only once Razorpay (via the organiser's token) says the
    // payment is captured for this exact order + amount. 'authorized' waits
    // for the payment.captured webhook (/api/razorpay/oauth/webhook).
    if (booking.payment.razorpayAccountId) {
      if (!verifyOAuthPaymentSignature({ orderId, paymentId, signature })) {
        return NextResponse.json({ error: 'Payment verification failed' }, { status: 400 })
      }
      const capture = await checkOAuthCapture({
        organiserId: booking.event.organiserId,
        paymentId,
        orderId,
        amount: booking.payment.amount,
      })
      if (capture === 'mismatch' || capture === 'other') {
        await prisma.payment.update({
          where: { bookingId: booking.id },
          data: { status: capture === 'mismatch' ? 'MISMATCH' : 'FAILED', razorpayPaymentId: paymentId },
        })
        return NextResponse.json({ error: 'Payment verification failed' }, { status: 400 })
      }
      if (capture === 'authorized') {
        await prisma.payment.update({ where: { bookingId: booking.id }, data: { razorpayPaymentId: paymentId } })
        return NextResponse.json({ ok: true, processing: true, booking: { id: booking.id, status: booking.status } }, { status: 202 })
      }
    }

    const verified = booking.payment.razorpayAccountId
      ? true // checked above (signature + captured on the organiser account)
      : verifyPaymentSignature({
      orderId,
      paymentId,
      signature,
    })
    if (!verified) {
      // Deliberately generic — don't leak *why* it failed.
      return NextResponse.json(
        { error: 'Payment verification failed' },
        { status: 400 }
      )
    }

    // B2 (23 Dec) - captured after the event lost its venue: record the
    // payment, then refund it in full (fee included) instead of confirming.
    if (await isEventVenueLost(booking.eventId)) {
      await prisma.payment.update({
        where: { bookingId: booking.id },
        data: { razorpayPaymentId: paymentId, status: booking.payment.status === 'WEBHOOK_CONFIRMED' ? 'WEBHOOK_CONFIRMED' : 'VERIFIED', verifiedAt: booking.payment.verifiedAt ?? new Date() },
      })
      await refundCaptureIfVenueLost(booking.id)
      return NextResponse.json({ ...venueLostBody(), refunded: true }, { status: 409 })
    }

    // Signature good. Transition booking + payment in one transaction.
    const [updatedPayment, updatedBooking] = await prisma.$transaction([
      prisma.payment.update({
        where: { bookingId: booking.id },
        data: {
          razorpayPaymentId: paymentId,
          // If the webhook already ran (WEBHOOK_CONFIRMED), don't
          // downgrade to VERIFIED — leave as WEBHOOK_CONFIRMED, which
          // is the stronger state.
          status:
            booking.payment.status === 'WEBHOOK_CONFIRMED'
              ? 'WEBHOOK_CONFIRMED'
              : 'VERIFIED',
          verifiedAt: booking.payment.verifiedAt ?? new Date(),
        },
      }),
      prisma.booking.update({
        where: { id: booking.id },
        data: {
          status: 'CONFIRMED',
          expiresAt: null,
        },
      }),
    ])
    await ensureTicketCode(booking.id)

    // Fire ticket delivery via after() rather than a bare un-awaited
    // call — the user is staring at a spinner right now so this still
    // doesn't block the response, but Vercel can freeze the runtime the
    // instant the response goes out, which was silently killing this
    // (and the milestone push nested inside it) before completion.
    // Idempotent either way (claims via `deliveredAt IS NULL`), so the
    // webhook can still safely retry-trigger if needed.
    after(() => deliverTicket(booking.id))

    return NextResponse.json({
      ok: true,
      booking: { id: updatedBooking.id, status: updatedBooking.status },
      payment: { status: updatedPayment.status },
    })
  } catch (err) {
    console.error('[bookings.confirm] error:', err)
    return NextResponse.json(
      { error: 'Failed to confirm booking' },
      { status: 500 }
    )
  }
}
