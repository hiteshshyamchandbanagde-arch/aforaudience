import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { createVenueOrder } from '@/lib/venue-online-pay.server'
import { findVenueSlotConflict } from '@/lib/venue-slot.server'
import { refundBlocksPaySteps, SLOT_TAKEN_MESSAGE } from '@/lib/venue-slot'

// R3 / GEN-2612-024 - organiser "Pay online ₹X" for an accepted venue
// booking: creates (or re-uses) a Razorpay order on the VENUE OWNER's
// connected account for the booking's stored total (no AforAudience fee).
// Returns { orderId, keyId (owner's public_token), amount, currency } for
// Checkout. Flag RAZORPAY_CONNECT OFF -> 404; not allowed -> 400 with code.
export const dynamic = 'force-dynamic'

const REASON_TEXT: Record<string, string> = {
  not_connected: 'This venue does not take online payment. Pay the venue directly.',
  not_awaiting: 'This booking is not waiting for payment.',
  expired: 'This booking expired: the payment deadline passed.',
  already_paid: 'This booking is already paid online.',
  bad_amount: 'This booking has no amount to pay online.',
}

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    const userId = (session?.user as { id?: string } | undefined)?.id
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const b = await prisma.venueBooking.findUnique({
      where: { id },
      select: {
        id: true, eventId: true, status: true, directPayStatus: true, expiresAt: true, amount: true, onlinePaidAt: true,
        venueId: true, fromDate: true, toDate: true, onlineRefundStatus: true,
        venue: { select: { ownerId: true } },
        organiser: { select: { userId: true, isApproved: true } },
      },
    })
    if (!b) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
    if (b.organiser.userId !== userId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!b.organiser.isApproved) return NextResponse.json({ error: 'Your Organiser account is still pending approval' }, { status: 403 })
    // B1 (23 Dec) - the slot must still be free (and no refund running) before an order opens.
    if (refundBlocksPaySteps(b)) return NextResponse.json({ error: 'This booking\'s online payment is being refunded.', code: 'REFUNDING' }, { status: 409 })
    if (await findVenueSlotConflict(b)) return NextResponse.json({ error: SLOT_TAKEN_MESSAGE, code: 'SLOT_TAKEN' }, { status: 409 })
    try {
      const order = await createVenueOrder(b)
      return NextResponse.json(order, { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      const code = (err as { code?: string }).code
      if (code && REASON_TEXT[code]) return NextResponse.json({ error: REASON_TEXT[code], code }, { status: 400 })
      throw err
    }
  } catch (err) {
    console.error('[venue-pay-online] order failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Could not start the online payment. Try again, or pay the venue directly.' }, { status: 502 })
  }
}
