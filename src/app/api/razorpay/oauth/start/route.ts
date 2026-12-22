import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { ROLE_COOKIE, STATE_COOKIE, STATE_TTL_MS, buildAuthorizeUrl, connectReturnPath, createOAuthState, oauthClientConfigured, parseConnectRole } from '@/lib/razorpay-oauth'

// R1 / GEN-2612-014 - organiser "Connect Razorpay": redirects to Razorpay's
// authorize page with a signed, user-bound, 10-min state. The state's nonce
// also goes in an httpOnly cookie so the callback can use it only once.
// Flag OFF -> 404. R3 / GEN-2612-024: ?as=venue connects the caller's
// VenueOwner profile instead (role carried to the callback in ROLE_COOKIE).
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.redirect(new URL('/login', req.url))
  const role = parseConnectRole(new URL(req.url).searchParams.get('as'))
  if (role === 'artist') {
    // R4 / GEN-2612-025 - ?as=artist connects the caller's Artist profile.
    const artist = await prisma.artist.findUnique({ where: { userId }, select: { id: true } })
    if (!artist) return NextResponse.json({ error: 'Not an Artist account' }, { status: 403 })
  } else if (role === 'venue') {
    const owner = await prisma.venueOwner.findUnique({ where: { userId }, select: { id: true } })
    if (!owner) return NextResponse.json({ error: 'Not a Venue Owner account' }, { status: 403 })
  } else {
    const organiser = await prisma.organiser.findUnique({ where: { userId }, select: { id: true } })
    if (!organiser) return NextResponse.json({ error: 'Not an Organiser account' }, { status: 403 })
  }
  if (!oauthClientConfigured()) return NextResponse.redirect(new URL(connectReturnPath(role, 'failed'), req.url))

  const { state, nonce } = createOAuthState(userId)
  const res = NextResponse.redirect(buildAuthorizeUrl(state))
  res.cookies.set(STATE_COOKIE, nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/razorpay/oauth',
    maxAge: Math.floor(STATE_TTL_MS / 1000),
  })
  res.cookies.set(ROLE_COOKIE, role, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/razorpay/oauth',
    maxAge: Math.floor(STATE_TTL_MS / 1000),
  })
  res.headers.set('Cache-Control', 'no-store')
  return res
}
