import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { getPlatformSettings, launchWaveBlock } from '@/lib/platform-settings'
import { partnerPhoneRefusalBody, partnerPhoneRequirement } from '@/lib/phone-gate'
import { logNewGenreRequests } from '@/lib/genre-requests'
import { validateArtistApplyGenres } from '@/lib/artist-apply-genre'

// Multi-role support - mirrors /api/organisers/apply's reasoning (only
// ADMIN excluded; role only auto-flips for true first-timers). Artist
// itself has no Admin-approval gate ("goes live immediately"), but even
// so, a second-role application here deliberately does NOT auto-switch
// the active role either - staying consistent with Organiser/Venue Owner
// means applying can never silently kick someone out of whatever
// dashboard they're currently using. They switch explicitly afterward via
// POST /api/users/me/switch-role, same as the other two roles.
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // S1b-a - W2 (onboarding) gate: no new applications while closed.
  const w2 = await launchWaveBlock('W2', user.role)
  if (w2) return NextResponse.json(w2.body, { status: w2.status })

  if (user.role === 'ADMIN') {
    return NextResponse.json({ error: "Admin accounts can't apply for a second role." }, { status: 400 })
  }

  const existing = await prisma.artist.findUnique({ where: { userId: user.id } })
  if (existing) {
    return NextResponse.json({ error: 'You already have an Artist account.' }, { status: 400 })
  }

  const body = await req.json().catch(() => ({}))
  // GenrePicker (session 39, PR #219/#220) sends a real string[] now -
  // the comma-string fallback stays for older callers. BUG-2612-005: at
  // least one genre is required (genre-less artists are invisible to filters).
  const checked = validateArtistApplyGenres(body?.genre)
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error }, { status: 400 })
  }
  const genre = checked.genre

  // BUG-2612-018 B - partners must have a VERIFIED phone, always (Hitesh,
  // 22 Dec). Only NEW applications are gated; existing partners keep working.
  const phoneCheck = partnerPhoneRequirement(user, await getPlatformSettings())
  if (!phoneCheck.ok) {
    return NextResponse.json(partnerPhoneRefusalBody(phoneCheck.reason), { status: 403 })
  }

  const isFirstRole = user.role === 'AUDIENCE'

  await prisma.$transaction([
    ...(isFirstRole ? [prisma.user.update({ where: { id: user.id }, data: { role: 'ARTIST' as const } })] : []),
    prisma.artist.create({ data: { userId: user.id, genre, styleTag: [], videoReel: [] } }),
  ])

  await logNewGenreRequests(genre)

  return NextResponse.json({
    message: isFirstRole
      ? "You're all set — your Artist profile is live. Head to your dashboard to fill in the rest and start applying to events."
      : "Your Artist profile is live. Switch to it from your Profile whenever you're ready - your current account stays exactly as it is until then.",
  })
}
