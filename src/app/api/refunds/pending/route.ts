import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { organiserPendingRefunds, ownerPendingRefunds } from '@/lib/refund-owed.server'

// R2 fix (22 Dec 2026) - totals for the "refunds waiting" dashboard banner:
// FAILED (owed) Razorpay OAuth refunds on the signed-in organiser's events
// (?scope=organiser) or from the venue owner's account (?scope=owner).
// Flag RAZORPAY_CONNECT OFF -> always { count: 0, paise: 0 } (no banner).
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const none = { count: 0, paise: 0 }
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json(none)
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const scope = new URL(req.url).searchParams.get('scope') === 'owner' ? 'owner' : 'organiser'
  try {
    if (scope === 'owner') {
      const owner = await prisma.venueOwner.findUnique({ where: { userId }, select: { id: true } })
      return NextResponse.json(owner ? await ownerPendingRefunds(owner.id) : none)
    }
    const org = await prisma.organiser.findUnique({ where: { userId }, select: { id: true } })
    return NextResponse.json(org ? await organiserPendingRefunds(org.id) : none)
  } catch (err) {
    console.error('[refunds/pending] failed', err)
    return NextResponse.json(none)
  }
}
