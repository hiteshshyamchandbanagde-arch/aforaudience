// B2 (23 Dec 2026) - a ticket payment captured AFTER the event lost its
// venue is refunded in full, AforAudience fee included, through the
// existing OAuth refund path (claims once; on failure stays owed and the
// cron retries hourly). The booking ends REFUNDED, no ticket is delivered.
import prisma from '@/lib/prisma'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { organiserCancelRefundPaise } from '@/lib/razorpay-oauth-payments'
import { refundOAuthBooking } from '@/lib/razorpay-oauth-payments.server'

/** True when the capture was refunded (or the refund is owed): the caller must not confirm. */
export async function refundCaptureIfVenueLost(bookingId: string): Promise<boolean> {
  const b = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, eventId: true, event: { select: { organiserId: true } }, payment: { select: { amount: true, razorpayAccountId: true, razorpayPaymentId: true } } },
  })
  if (!b || !(await isEventVenueLost(b.eventId))) return false
  await prisma.booking.updateMany({ where: { id: b.id, status: { in: ['PENDING', 'CONFIRMED'] } }, data: { status: 'CANCELLED', expiresAt: null } })
  if (b.payment?.razorpayAccountId && b.payment.razorpayPaymentId) {
    try {
      const r = await refundOAuthBooking({ bookingId: b.id, organiserId: b.event.organiserId, amountPaise: organiserCancelRefundPaise(b.payment.amount), reason: 'venue_lost' })
      if (r) await prisma.booking.update({ where: { id: b.id }, data: { status: 'REFUNDED', refundAmount: r.amount / 100 } })
    } catch (err) {
      console.error('[venue-lost] ticket refund failed (kept owed, retried hourly)', { bookingId: b.id }, err)
    }
  } else {
    // Platform-key payment (pre-Connect): no owed/retry path exists; flag it for a human.
    console.error('[venue-lost] platform-key capture after venue lost needs a manual refund', { bookingId: b.id })
  }
  return true
}
