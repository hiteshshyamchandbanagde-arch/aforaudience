import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { verifyOAuthPaymentSignature } from '@/lib/razorpay-oauth-payments'
import { applyVenueCapture, checkVenueCapture } from '@/lib/venue-online-pay.server'

// R3 / GEN-2612-024 - Checkout handler result for a venue "Pay online":
// { razorpay_order_id, razorpay_payment_id, razorpay_signature }. Verifies
// the OAuth signature, then asks the OWNER's account that the payment is
// captured for this order + amount (authoritative), then confirms the
// booking exactly like the owner's "Confirm payment received". The partner
// webhook (payment.captured) does the same if this call never arrives.
// Idempotent. Flag RAZORPAY_CONNECT OFF -> 404.
export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    const userId = (session?.user as { id?: string } | undefined)?.id
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const orderId = String(body?.razorpay_order_id ?? '')
    const paymentId = String(body?.razorpay_payment_id ?? '')
    const signature = String(body?.razorpay_signature ?? '')
    if (!orderId || !paymentId || !signature) return NextResponse.json({ error: 'Missing payment details' }, { status: 400 })

    const b = await prisma.venueBooking.findUnique({
      where: { id },
      select: { id: true, onlineOrderId: true, onlineAmountPaise: true, venue: { select: { ownerId: true } }, organiser: { select: { userId: true } } },
    })
    if (!b) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
    if (b.organiser.userId !== userId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!b.onlineOrderId || b.onlineOrderId !== orderId || !b.onlineAmountPaise) {
      return NextResponse.json({ error: 'This payment does not match the booking' }, { status: 400 })
    }
    if (!verifyOAuthPaymentSignature({ orderId, paymentId, signature })) {
      return NextResponse.json({ error: 'Payment signature check failed' }, { status: 400 })
    }
    const state = await checkVenueCapture({ venueOwnerId: b.venue.ownerId, paymentId, orderId, amount: b.onlineAmountPaise })
    if (state === 'mismatch') return NextResponse.json({ error: 'This payment does not match the booking' }, { status: 400 })
    if (state !== 'captured') {
      // Authorized but not yet captured: the webhook confirms it when it lands.
      return NextResponse.json({ ok: true, pending: true })
    }
    const outcome = await applyVenueCapture(b.id, { paymentId, amount: b.onlineAmountPaise })
    if (outcome === 'confirmed' || outcome === 'already') return NextResponse.json({ ok: true, confirmed: true })
    if (outcome === 'refunded' || outcome === 'conflict') {
      return NextResponse.json({ error: 'This booking is no longer available, so your payment is being refunded in full.', code: 'REFUNDED' }, { status: 409 })
    }
    return NextResponse.json({ error: 'This payment does not match the booking' }, { status: 400 })
  } catch (err) {
    console.error('[venue-pay-online] confirm failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Could not confirm the payment yet. If money left your account, the booking confirms automatically shortly.' }, { status: 502 })
  }
}
