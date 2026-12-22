import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { ROLE_COOKIE, STATE_COOKIE, connectReturnPath, exchangeCode, parseConnectRole, verifyOAuthState, type ConnectRole } from '@/lib/razorpay-oauth'
import { saveOrganiserConnection } from '@/lib/razorpay-oauth.server'
import { saveOwnerConnection } from '@/lib/venue-online-pay.server'
import { saveArtistConnection } from '@/lib/artist-online-pay.server'

// R1 / GEN-2612-014 - Razorpay sends the organiser back here with ?code&state
// (or ?error=access_denied). Verifies the state (CSRF, user-bound, 10 min,
// single use via the cookie nonce, which is cleared on every outcome),
// exchanges the code, stores the encrypted tokens, then returns to Payouts
// with ?razorpay=connected|denied|failed. Flag OFF -> 404. Never logs tokens.
export const dynamic = 'force-dynamic'

// R3 / GEN-2612-024 - ROLE_COOKIE (set by start) says organiser or venue owner.
function back(req: Request, outcome: 'connected' | 'denied' | 'failed', role: ConnectRole = 'organiser') {
  const res = NextResponse.redirect(new URL(connectReturnPath(role, outcome), req.url))
  res.cookies.set(STATE_COOKIE, '', { path: '/api/razorpay/oauth', maxAge: 0 })
  res.cookies.set(ROLE_COOKIE, '', { path: '/api/razorpay/oauth', maxAge: 0 })
  res.headers.set('Cache-Control', 'no-store')
  return res
}

export async function GET(req: Request) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const url = new URL(req.url)
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.redirect(new URL('/login', req.url))

  const jar = await cookies()
  const cookieNonce = jar.get(STATE_COOKIE)?.value ?? null
  const role = parseConnectRole(jar.get(ROLE_COOKIE)?.value)
  const check = verifyOAuthState(url.searchParams.get('state'), { userId, cookieNonce })
  if (!check.ok) {
    console.warn('[razorpay-oauth] callback state rejected:', check.reason)
    return back(req, 'failed', role)
  }
  if (url.searchParams.get('error')) return back(req, url.searchParams.get('error') === 'access_denied' ? 'denied' : 'failed', role)
  const code = url.searchParams.get('code')
  if (!code) return back(req, 'failed', role)

  const profile = role === 'artist'
    ? await prisma.artist.findUnique({ where: { userId }, select: { id: true } })
    : role === 'venue'
      ? await prisma.venueOwner.findUnique({ where: { userId }, select: { id: true } })
      : await prisma.organiser.findUnique({ where: { userId }, select: { id: true } })
  if (!profile) return back(req, 'failed', role)
  try {
    const tokens = await exchangeCode(code)
    if (!tokens.razorpayAccountId) throw new Error('no razorpay_account_id in token response')
    if (role === 'artist') await saveArtistConnection(profile.id, tokens)
    else if (role === 'venue') await saveOwnerConnection(profile.id, tokens)
    else await saveOrganiserConnection(profile.id, tokens)
  } catch (e) {
    console.error('[razorpay-oauth] code exchange failed:', e instanceof Error ? e.message : 'unknown')
    return back(req, 'failed', role)
  }
  return back(req, 'connected', role)
}
