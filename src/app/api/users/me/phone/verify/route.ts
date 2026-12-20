import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { getPlatformSettings } from '@/lib/platform-settings'
import { smsOtpBlock } from '@/lib/phone-gate'
import { verifyOtp } from '@/lib/otp'
import { PHONE_IN_USE_BODY, normaliseIndianMobile } from '@/lib/add-phone'

// POST /api/users/me/phone/verify  { phone, code }
//
// BUG-2612-018 part A - checks the PHONE_ADD code sent by .../phone/request
// and only then, in one write, saves the number and marks it verified for
// the session user. The client calls next-auth update() afterwards so
// session.user.needsPhoneVerification is recomputed (lib/auth.ts).
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const smsOff = smsOtpBlock(await getPlatformSettings())
  if (smsOff) return NextResponse.json(smsOff.body, { status: smsOff.status })

  const body = (await req.json().catch(() => ({}))) as { phone?: unknown; code?: unknown }
  const phone = normaliseIndianMobile(body?.phone)
  const code = typeof body?.code === 'string' ? body.code.trim() : ''
  if (!phone) {
    return NextResponse.json({ error: 'Enter a valid 10-digit Indian mobile number.', code: 'INVALID_PHONE' }, { status: 400 })
  }
  if (!/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: 'Enter the 6-digit code.', code: 'INVALID_CODE' }, { status: 400 })
  }

  const owner = await prisma.user.findFirst({ where: { phone }, select: { id: true } })
  if (owner && owner.id !== userId) return NextResponse.json(PHONE_IN_USE_BODY, { status: 409 })

  const result = await verifyOtp(phone, code, 'PHONE_ADD')
  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? 'Incorrect code.', code: 'INVALID_CODE' }, { status: 400 })
  }

  // One write, after the code is correct. User.phone has no unique index,
  // so the "nobody else has it" re-check and the write share one
  // serializable transaction; a concurrent claim fails it (P2034), and a
  // future unique index would fail it with P2002 - both mean PHONE_IN_USE.
  try {
    const saved = await prisma.$transaction(
      async (tx) => {
        const taken = await tx.user.findFirst({ where: { phone, NOT: { id: userId } }, select: { id: true } })
        if (taken) return false
        await tx.user.update({ where: { id: userId }, data: { phone, isVerified: true } })
        return true
      },
      { isolationLevel: 'Serializable' }
    )
    if (!saved) return NextResponse.json(PHONE_IN_USE_BODY, { status: 409 })
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code === 'P2002' || code === 'P2034') return NextResponse.json(PHONE_IN_USE_BODY, { status: 409 })
    throw err
  }
  return NextResponse.json({ ok: true, phone })
}
