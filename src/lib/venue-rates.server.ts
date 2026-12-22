import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import type { RateViewer } from '@/lib/venue-rates'

// GEN-2612-010 - who is looking, for the rental-rate gate (venue page and
// the public venue APIs). Any failure reads as logged out: the safe side,
// no rates.
export async function getRateViewer(): Promise<RateViewer> {
  try {
    const session = await getServerSession(authOptions)
    const userId = (session?.user as { id?: string } | undefined)?.id
    if (!userId) return null
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, organiser: { select: { isApproved: true } } },
    })
    if (!user) return null
    return { userId: user.id, role: user.role, organiserApproved: user.organiser ? user.organiser.isApproved : null }
  } catch (err) {
    console.error('Failed to read rate viewer:', err)
    return null
  }
}
