import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { getPlatformSettings } from '@/lib/platform-settings'
import { smsOtpBlock } from '@/lib/phone-gate'
import { generateAndSendOtp } from '@/lib/otp'
import { ADD_PHONE_WINDOW_MS, PHONE_IN_USE_BODY, addPhoneDecision, normaliseIndianMobile } from '@/lib/add-phone'

// POST /api/users/me/phone/request  { phone }
//
// BUG-2612-018 part A - a signed-in user with no phone (Google sign-up) or
// changing theirs asks for a one-time code to the NEW number. Nothing is
// written to the user here: the phone is only saved by .../phone/verify
// after a correct code. Refusals: 404 while SMS OTP is off, 400 invalid
// number, 409 PHONE_IN_USE (another account; never says which), 429 after
// 5 PHONE_ADD codes for the number in 24 h.
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const smsOff = smsOtpBlock(await getPlatformSettings())
  if (smsOff) return NextResponse.json(smsOff.body, { status: smsOff.status })

  const body = (await req.json().catch(() => ({}))) as { phone?: unknown }
  const phone = normaliseIndianMobile(body?.phone)

  const [owner, recentRequests] = phone
    ? await Promise.all([
        prisma.user.findFirst({ where: { phone }, select: { id: true } }),
        prisma.otp.count({
          where: { phone, purpose: 'PHONE_ADD', createdAt: { gte: new Date(Date.now() - ADD_PHONE_WINDOW_MS) } },
        }),
      ])
    : [null, 0]

  const decision = addPhoneDecision({
    sessionUserId: userId,
    phone,
    existingOwnerId: owner?.id ?? null,
    smsOn: true,
    recentRequests,
  })
  if (decision === 'INVALID_PHONE' || !phone) {
    return NextResponse.json({ error: 'Enter a valid 10-digit Indian mobile number.', code: 'INVALID_PHONE' }, { status: 400 })
  }
  if (decision === 'PHONE_IN_USE') return NextResponse.json(PHONE_IN_USE_BODY, { status: 409 })
  if (decision === 'TOO_MANY') {
    return NextResponse.json(
      { error: 'Too many codes requested for this number today. Try again tomorrow.', code: 'TOO_MANY_REQUESTS' },
      { status: 429 }
    )
  }

  try {
    const result = await generateAndSendOtp(phone, 'PHONE_ADD')
    return NextResponse.json({ ok: true, phone, devOtp: result.devCode }) // devOtp only outside production
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to send OTP.'
    return NextResponse.json({ error: message, code: 'OTP_SEND_FAILED' }, { status: 429 })
  }
}
