import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { getPlatformSettings } from '@/lib/platform-settings'
import { phoneVerificationRequired } from '@/lib/phone-gate'
import { PHONE_IN_USE_BODY, normaliseIndianMobile, savePhoneWithoutOtpDecision } from '@/lib/add-phone'

// POST /api/users/me/phone  { phone }
//
// BUG-2612-018 part B - while SMS OTP is OFF (prod today) no code can be
// sent, so a signed-in user saves a number directly. It is saved
// UNVERIFIED (isVerified untouched). While SMS OTP is ON this returns 404:
// .../phone/request + .../phone/verify are the only way. Same normalising
// and generic PHONE_IN_USE refusal as part A.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const smsOn = phoneVerificationRequired(await getPlatformSettings())
  const body = (await req.json().catch(() => ({}))) as { phone?: unknown }
  const phone = normaliseIndianMobile(body?.phone)
  const owner = phone && !smsOn ? await prisma.user.findFirst({ where: { phone }, select: { id: true } }) : null

  const decision = savePhoneWithoutOtpDecision({ sessionUserId: userId, phone, existingOwnerId: owner?.id ?? null, smsOn })
  if (decision === 'SMS_ON') {
    return NextResponse.json({ error: 'Verify your number with a code instead.', code: 'USE_OTP' }, { status: 404 })
  }
  if (decision === 'INVALID_PHONE' || !phone) {
    return NextResponse.json({ error: 'Enter a valid 10-digit Indian mobile number.', code: 'INVALID_PHONE' }, { status: 400 })
  }
  if (decision === 'PHONE_IN_USE') return NextResponse.json(PHONE_IN_USE_BODY, { status: 409 })

  // Same serializable re-check + write as .../phone/verify, but the phone
  // stays unverified. A changed number drops any old verification.
  try {
    const saved = await prisma.$transaction(
      async (tx) => {
        const taken = await tx.user.findFirst({ where: { phone, NOT: { id: userId } }, select: { id: true } })
        if (taken) return false
        const me = await tx.user.findUnique({ where: { id: userId }, select: { phone: true } })
        await tx.user.update({
          where: { id: userId },
          data: me?.phone === phone ? { phone } : { phone, isVerified: false },
        })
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
  return NextResponse.json({ ok: true, phone, verified: false })
}
