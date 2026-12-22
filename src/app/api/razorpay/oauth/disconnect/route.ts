import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { oauthMode, parseConnectRole, revokeAccessToken } from '@/lib/razorpay-oauth'
import { tokenCodec } from '@/lib/razorpay-oauth.server'

// R1 / GEN-2612-014 - organiser "Disconnect": revokes the access token at
// Razorpay (best effort - a token Razorpay already dropped must not block
// the organiser), then marks the row REVOKED and clears every token.
// Flag OFF -> 404.
export const dynamic = 'force-dynamic'

// R3 / GEN-2612-024 - ?as=venue disconnects the caller's venue-owner connection.
export async function POST(req: Request) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const mode = oauthMode()
  let row
  const role = parseConnectRole(new URL(req.url).searchParams.get('as'))
  if (role === 'artist') {
    // R4 / GEN-2612-025 - ?as=artist disconnects the caller's artist connection.
    const artist = await prisma.artist.findUnique({ where: { userId }, select: { id: true } })
    if (!artist) return NextResponse.json({ error: 'Not an Artist account' }, { status: 403 })
    row = await prisma.organiserRazorpayConnection.findUnique({ where: { artistId_mode: { artistId: artist.id, mode } } })
  } else if (role === 'venue') {
    const owner = await prisma.venueOwner.findUnique({ where: { userId }, select: { id: true } })
    if (!owner) return NextResponse.json({ error: 'Not a Venue Owner account' }, { status: 403 })
    row = await prisma.organiserRazorpayConnection.findUnique({ where: { venueOwnerId_mode: { venueOwnerId: owner.id, mode } } })
  } else {
    const organiser = await prisma.organiser.findUnique({ where: { userId }, select: { id: true } })
    if (!organiser) return NextResponse.json({ error: 'Not an Organiser account' }, { status: 403 })
    row = await prisma.organiserRazorpayConnection.findUnique({ where: { organiserId_mode: { organiserId: organiser.id, mode } } })
  }
  if (!row || row.status === 'REVOKED') return NextResponse.json({ enabled: true, status: 'NOT_CONNECTED', accountId: null, mode })

  if (row.accessTokenEnc) {
    try {
      await revokeAccessToken(tokenCodec.decrypt(row.accessTokenEnc))
    } catch (e) {
      console.warn('[razorpay-oauth] revoke failed (connection still cleared):', e instanceof Error ? e.message : 'unknown')
    }
  }
  await prisma.organiserRazorpayConnection.update({
    where: { id: row.id },
    data: { status: 'REVOKED', revokedAt: new Date(), accessTokenEnc: null, refreshTokenEnc: null, publicToken: null, tokenExpiresAt: null },
  })
  return NextResponse.json({ enabled: true, status: 'NOT_CONNECTED', accountId: null, mode })
}
