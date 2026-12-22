import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { verifyOAuthPaymentSignature } from '@/lib/razorpay-oauth-payments'
import { artistPayDirection } from '@/lib/artist-online-pay'
import { applyArtistCapture, checkArtistCapture } from '@/lib/artist-online-pay.server'

// R4 / GEN-2612-025 - Checkout handler result for an artist "Pay online":
// { razorpay_order_id, razorpay_payment_id, razorpay_signature }. Only the
// payer. Verifies the OAuth signature, asks the PAYEE's account that the
// payment is captured for this order + amount (authoritative), then
// confirms the slot exactly like the payee's "Confirm payment received".
// The partner webhook (payment.captured) does the same if this never
// arrives. Idempotent. Flag RAZORPAY_CONNECT OFF -> 404.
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

    const p = await prisma.performance.findUnique({
      where: { id },
      select: {
        id: true, compensationType: true, feeAmount: true, buyInAmount: true, onlineOrderId: true, onlineAmountPaise: true,
        artist: { select: { userId: true } }, event: { select: { organiser: { select: { userId: true } } } },
      },
    })
    if (!p) return NextResponse.json({ error: 'Performance not found' }, { status: 404 })
    const dir = artistPayDirection(p)
    const payerUserId = dir?.payer === 'ARTIST' ? p.artist.userId : p.event.organiser.userId
    if (!dir || payerUserId !== userId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!p.onlineOrderId || p.onlineOrderId !== orderId || !p.onlineAmountPaise) {
      return NextResponse.json({ error: 'This payment does not match the slot' }, { status: 400 })
    }
    if (!verifyOAuthPaymentSignature({ orderId, paymentId, signature })) {
      return NextResponse.json({ error: 'Payment signature check failed' }, { status: 400 })
    }
    const state = await checkArtistCapture({ performanceId: p.id, paymentId, orderId, amount: p.onlineAmountPaise })
    if (state === 'mismatch') return NextResponse.json({ error: 'This payment does not match the slot' }, { status: 400 })
    if (state !== 'captured') return NextResponse.json({ ok: true, pending: true })
    const outcome = await applyArtistCapture(p.id, { paymentId, amount: p.onlineAmountPaise })
    if (outcome === 'confirmed' || outcome === 'already') return NextResponse.json({ ok: true, confirmed: true })
    if (outcome === 'refunded') {
      return NextResponse.json({ error: 'This slot is no longer available, so your payment is being refunded in full.', code: 'REFUNDED' }, { status: 409 })
    }
    return NextResponse.json({ error: 'This payment does not match the slot' }, { status: 400 })
  } catch (err) {
    console.error('[artist-pay-online] confirm failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Could not confirm the payment yet. If money left your account, the slot confirms automatically shortly.' }, { status: 502 })
  }
}
