import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { ADMIN_QUEUE_WHERE, CANCELLED_NOTE_ERROR } from '@/lib/admin-queue'
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { sendNoteRejectedEmail } from '@/lib/email'
import { buildNoteRejectedMessage, buildNoteApprovedMessage } from '@/lib/event-note-review'

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  if (!session?.user) return null
  const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
  return user?.role === 'ADMIN' ? user : null
}

// FEAT-2608-045 (11 Aug) - organiser-authored event "special notes"
// awaiting review before they're shown publicly. Same collapsible-section
// + approve/reject pattern as /api/admin/genre-requests, except reject
// here requires a reason (Hitesh: "reject with reason make sense") since
// an organiser needs to know what to fix, unlike a genre tag that's just
// silently not added to the shared filter list.
export async function GET() {
  const admin = await requireAdmin()
  if (!admin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const pending = await prisma.event.findMany({
    where: ADMIN_QUEUE_WHERE.eventNotes,
    select: {
      id: true,
      title: true,
      specialNotes: true,
      date: true,
      organiser: { select: { orgName: true } },
    },
    orderBy: { updatedAt: 'asc' },
  })
  return NextResponse.json({ pending })
}

export async function PATCH(req: Request) {
  const admin = await requireAdmin()
  if (!admin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id, action, reason } = await req.json().catch(() => ({}))
  if (typeof id !== 'string' || !['approve', 'reject'].includes(action)) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }
  if (action === 'reject' && (typeof reason !== 'string' || !reason.trim())) {
    return NextResponse.json({ error: 'A rejection reason is required' }, { status: 400 })
  }

  const event = await prisma.event.findUnique({ where: { id }, select: { specialNotesStatus: true, status: true } })
  // Batch 4 A2 item 2: a page opened before the show was cancelled gets a
  // clear answer, not a review of a note nobody will see.
  if (event?.status === 'CANCELLED') {
    return NextResponse.json({ error: CANCELLED_NOTE_ERROR }, { status: 409 })
  }
  if (!event || event.specialNotesStatus !== 'PENDING') {
    return NextResponse.json({ error: 'Nothing pending for this event' }, { status: 404 })
  }

  const updated = await prisma.event.update({
    where: { id },
    data: {
      specialNotesStatus: action === 'approve' ? 'APPROVED' : 'REJECTED',
      specialNotesRejectionReason: action === 'reject' ? reason.trim().slice(0, 300) : null,
      specialNotesReviewedAt: new Date(),
    },
  })

  // BUG-2612-023 - the organiser is told when their note is rejected
  // (push + email; the event page also shows a banner). Before this the
  // reason only showed inside Edit Event, so nobody knew to look.
  if (action === 'reject') {
    const organiserUser = await prisma.organiser.findUnique({
      where: { id: updated.organiserId },
      select: { user: { select: { id: true, email: true } } },
    })
    const user = organiserUser?.user
    if (user) {
      const msg = buildNoteRejectedMessage({
        eventId: updated.id,
        eventTitle: updated.title,
        reason: updated.specialNotesRejectionReason || reason,
      })
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
      notifyAfterResponse(async () => {
        await Promise.all([
          sendPushToUser(user.id, msg),
          user.email ? sendNoteRejectedEmail(user.email, msg, `${appUrl}${msg.url}`) : Promise.resolve(),
        ])
      }, 'note-rejected')
    }
  }

  // GEN-2612-015 - and when it is approved (push only, mirrors the reject
  // push; the event page shows a "Note approved" status).
  if (action === 'approve') {
    const organiserUser = await prisma.organiser.findUnique({
      where: { id: updated.organiserId },
      select: { userId: true },
    })
    if (organiserUser?.userId) {
      const msg = buildNoteApprovedMessage({ eventId: updated.id, eventTitle: updated.title })
      notifyAfterResponse(() => sendPushToUser(organiserUser.userId, msg), 'note-approved')
    }
  }

  return NextResponse.json(updated)
}
