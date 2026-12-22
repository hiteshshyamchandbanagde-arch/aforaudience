import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { getConnectionView } from '@/lib/razorpay-oauth.server'
import { parseConnectRole } from '@/lib/razorpay-oauth'
import { getOwnerConnectionView } from '@/lib/venue-online-pay.server'
import { getArtistConnectionView } from '@/lib/artist-online-pay.server'

// R1 / GEN-2612-014 - Payouts page reads this first. Flag OFF -> { enabled:
// false } (200, so the page falls back to the old Route UI without an error).
export const dynamic = 'force-dynamic'

// R3 / GEN-2612-024 - ?as=venue reads the caller's venue-owner connection.
export async function GET(req: Request) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ enabled: false })
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const role = parseConnectRole(new URL(req.url).searchParams.get('as'))
  if (role === 'artist') {
    // R4 / GEN-2612-025 - ?as=artist reads the caller's artist connection.
    const artist = await prisma.artist.findUnique({ where: { userId }, select: { id: true } })
    if (!artist) return NextResponse.json({ error: 'Not an Artist account' }, { status: 403 })
    return NextResponse.json({ enabled: true, ...(await getArtistConnectionView(artist.id)) }, { headers: { 'Cache-Control': 'no-store' } })
  }
  if (role === 'venue') {
    const owner = await prisma.venueOwner.findUnique({ where: { userId }, select: { id: true } })
    if (!owner) return NextResponse.json({ error: 'Not a Venue Owner account' }, { status: 403 })
    return NextResponse.json({ enabled: true, ...(await getOwnerConnectionView(owner.id)) }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const organiser = await prisma.organiser.findUnique({ where: { userId }, select: { id: true } })
  if (!organiser) return NextResponse.json({ error: 'Not an Organiser account' }, { status: 403 })
  return NextResponse.json({ enabled: true, ...(await getConnectionView(organiser.id)) }, { headers: { 'Cache-Control': 'no-store' } })
}
