import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { getConnectionView } from '@/lib/razorpay-oauth.server'

// R1 / GEN-2612-014 - Payouts page reads this first. Flag OFF -> { enabled:
// false } (200, so the page falls back to the old Route UI without an error).
export const dynamic = 'force-dynamic'

export async function GET() {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ enabled: false })
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const organiser = await prisma.organiser.findUnique({ where: { userId }, select: { id: true } })
  if (!organiser) return NextResponse.json({ error: 'Not an Organiser account' }, { status: 403 })
  return NextResponse.json({ enabled: true, ...(await getConnectionView(organiser.id)) }, { headers: { 'Cache-Control': 'no-store' } })
}
