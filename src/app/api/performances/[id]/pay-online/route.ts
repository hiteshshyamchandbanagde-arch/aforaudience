import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { artistPayDirection, callerSide } from '@/lib/artist-online-pay'
import { artistMayPayOnline } from '@/lib/artist-payment-mode'
import { createArtistOrder } from '@/lib/artist-online-pay.server'

// R4 / GEN-2612-025 - "Pay buy-in online ₹X" (artist -> organiser's account)
// and "Pay artist online ₹X" (organiser -> artist's account) on an approved
// lineup row waiting for payment. Creates (or re-uses) a Razorpay order on
// the PAYEE's connected account for the stored agreed amount (no
// AforAudience fee). Returns { orderId, keyId (payee's public_token),
// amount, currency, kind } for Checkout. Flag RAZORPAY_CONNECT OFF -> 404;
// not the payer -> 403; not allowed -> 400 with code.
export const dynamic = 'force-dynamic'

const REASON_TEXT: Record<string, string> = {
  no_terms: 'There is nothing to pay online for this slot.',
  not_connected: 'The other side does not take online payment. Pay directly.',
  cancelled: 'This slot was cancelled.',
  not_awaiting: 'This slot is not waiting for payment.',
  expired: 'This slot expired: the payment deadline passed.',
  already_paid: 'This slot is already paid online.',
  bad_amount: 'This slot has no amount to pay online.',
  at_venue: 'This buy-in is paid to the organiser at the venue, not online.',
}

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    const userId = (session?.user as { id?: string } | undefined)?.id
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const p = await prisma.performance.findUnique({
      where: { id },
      select: {
        id: true, eventId: true, artistId: true, compensationType: true, feeAmount: true, buyInAmount: true,
        directPayStatus: true, expiresAt: true, cancelledAt: true, onlinePaidAt: true,
        artist: { select: { userId: true } },
        event: { select: { organiserId: true, status: true, artistPaymentMode: true, organiser: { select: { userId: true } } } },
      },
    })
    if (!p) return NextResponse.json({ error: 'Performance not found' }, { status: 404 })
    // 23 Dec B2-A2 - no payment for a cancelled event or slot (409).
    if (p.event.status === 'CANCELLED' || p.cancelledAt) {
      return NextResponse.json({ error: p.event.status === 'CANCELLED' ? 'This event was cancelled. Nothing to pay.' : REASON_TEXT.cancelled, code: 'cancelled' }, { status: 409 })
    }
    const dir = artistPayDirection(p)
    if (!dir) return NextResponse.json({ error: REASON_TEXT.no_terms, code: 'no_terms' }, { status: 400 })
    const actor = callerSide(dir.payer, p.artist.userId === userId, p.event.organiser.userId === userId)
    if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (actor !== dir.payer) return NextResponse.json({ error: `Only the ${dir.payer === 'ARTIST' ? 'artist' : 'organiser'} pays this.`, code: 'not_payer' }, { status: 403 })
    // B5 - "At the venue" Buy-in: the server refuses an artist payment order.
    if (dir.kind === 'BUY_IN' && !artistMayPayOnline(p.event.artistPaymentMode)) {
      return NextResponse.json({ error: REASON_TEXT.at_venue, code: 'at_venue' }, { status: 400 })
    }
    try {
      const order = await createArtistOrder({ ...p, event: { organiserId: p.event.organiserId, status: p.event.status } }, actor)
      return NextResponse.json(order, { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      const code = (err as { code?: string }).code
      if (code && REASON_TEXT[code]) return NextResponse.json({ error: REASON_TEXT[code], code }, { status: code === 'cancelled' ? 409 : 400 })
      throw err
    }
  } catch (err) {
    console.error('[artist-pay-online] order failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Could not start the online payment. Try again, or pay directly.' }, { status: 502 })
  }
}
