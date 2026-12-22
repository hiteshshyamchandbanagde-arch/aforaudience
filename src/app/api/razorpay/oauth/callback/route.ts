import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { STATE_COOKIE, exchangeCode, payoutsReturnPath, verifyOAuthState } from '@/lib/razorpay-oauth'
import { saveOrganiserConnection } from '@/lib/razorpay-oauth.server'

// R1 / GEN-2612-014 - Razorpay sends the organiser back here with ?code&state
// (or ?error=access_denied). Verifies the state (CSRF, user-bound, 10 min,
// single use via the cookie nonce, which is cleared on every outcome),
// exchanges the code, stores the encrypted tokens, then returns to Payouts
// with ?razorpay=connected|denied|failed. Flag OFF -> 404. Never logs tokens.
export const dynamic = 'force-dynamic'

function back(req: Request, outcome: 'connected' | 'denied' | 'failed') {
  const res = NextResponse.redirect(new URL(payoutsReturnPath(outcome), req.url))
  res.cookies.set(STATE_COOKIE, '', { path: '/api/razorpay/oauth', maxAge: 0 })
  res.headers.set('Cache-Control', 'no-store')
  return res
}

export async function GET(req: Request) {
  if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const url = new URL(req.url)
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.redirect(new URL('/login', req.url))

  const cookieNonce = (await cookies()).get(STATE_COOKIE)?.value ?? null
  const check = verifyOAuthState(url.searchParams.get('state'), { userId, cookieNonce })
  if (!check.ok) {
    console.warn('[razorpay-oauth] callback state rejected:', check.reason)
    return back(req, 'failed')
  }
  if (url.searchParams.get('error')) return back(req, url.searchParams.get('error') === 'access_denied' ? 'denied' : 'failed')
  const code = url.searchParams.get('code')
  if (!code) return back(req, 'failed')

  const organiser = await prisma.organiser.findUnique({ where: { userId }, select: { id: true } })
  if (!organiser) return back(req, 'failed')
  try {
    const tokens = await exchangeCode(code)
    if (!tokens.razorpayAccountId) throw new Error('no razorpay_account_id in token response')
    await saveOrganiserConnection(organiser.id, tokens)
  } catch (e) {
    console.error('[razorpay-oauth] code exchange failed:', e instanceof Error ? e.message : 'unknown')
    return back(req, 'failed')
  }
  return back(req, 'connected')
}
