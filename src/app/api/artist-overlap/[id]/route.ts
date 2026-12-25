// Batch 4 part B item 4 (25 Dec 2026) - the already-booked organiser (A)
// answers an artist's overlap request. Only that show's organiser or an
// admin may answer; an answer after the deadline is 409. The answer body
// never carries either show's title, id or organiser.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { decideOverlapRequest } from '@/lib/artist-overlap.server'

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id }, select: { id: true, role: true } })
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })

    const { decision } = await req.json().catch(() => ({}))
    if (decision !== 'APPROVE' && decision !== 'DECLINE') {
      return NextResponse.json({ error: 'Invalid decision' }, { status: 400 })
    }
    const result = await decideOverlapRequest(prisma, id, user, decision, new Date())
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })

    for (const p of result.pushes) notifyAfterResponse(() => sendPushToUser(p.userId, p.push), 'overlap-answer')
    return NextResponse.json({ status: result.status })
  } catch (err) {
    console.error('[artist-overlap PATCH] error:', err)
    return NextResponse.json({ error: 'Failed to save the answer' }, { status: 500 })
  }
}
