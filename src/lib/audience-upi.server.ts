import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { sendPushToUser } from '@/lib/push'
import { eventStartAt } from '@/lib/pay-at-entry'
import {
  UPI_PAY_REMINDER_LEAD_MS,
  buildUpiConfirmReminderPush,
  buildUpiPayReminderPush,
  isAwaitingOrganiserConfirm,
  shouldRemindAudienceToPay,
  shouldRemindOrganiserToConfirm,
} from '@/lib/audience-upi'

// GEN-2612-022 FIX-1 - audience UPI reminders, run from the existing
// 15-minute cron (/api/cron/post-show-rating-prompts) next to the venue
// direct-pay expiry pass. Window-based (see inReminderWindow), so no
// "reminded at" column. Nothing runs while the AUDIENCE_UPI flag is OFF.
const DAY_MS = 24 * 60 * 60 * 1000

// Batch 3 item 3 - each query is capped so one cron run stays small.
const UPI_REMINDER_BATCH = 200

export async function sendAudienceUpiReminders(now: Date = new Date()): Promise<{ audience: number; organisers: number }> {
  if (!isFlagOn('AUDIENCE_UPI')) return { audience: 0, organisers: 0 }
  const t = now.getTime()

  // 1. Audience: held seats, "I've paid" not tapped, ~15 min left.
  const held = await prisma.booking.findMany({
    where: {
      status: 'PENDING',
      paymentMethod: 'DIRECT',
      upiPaidMarkedAt: null,
      upiConfirmedAt: null,
      expiresAt: { gt: now, lte: new Date(t + UPI_PAY_REMINDER_LEAD_MS) },
      event: { paymentMode: 'UPI_DIRECT' },
    },
    select: {
      id: true,
      userId: true,
      status: true,
      paymentMethod: true,
      expiresAt: true,
      upiPaidMarkedAt: true,
      upiConfirmedAt: true,
      totalAmount: true,
      event: { select: { organiser: { select: { orgName: true } } } },
    },
    orderBy: { expiresAt: 'asc' },
    take: UPI_REMINDER_BATCH,
  })
  let audience = 0
  for (const b of held) {
    if (!shouldRemindAudienceToPay(b, t)) continue
    await sendPushToUser(
      b.userId,
      buildUpiPayReminderPush({
        amount: Number(b.totalAmount ?? 0),
        organiserName: b.event.organiser?.orgName ?? '',
        bookingId: b.id,
      })
    )
    audience++
  }

  // 2. Organiser: payments still unconfirmed 1 h before the event starts.
  // Loose date bound in SQL (start is date + startTime), exact check in code.
  const awaiting = await prisma.booking.findMany({
    where: {
      status: 'PENDING',
      paymentMethod: 'DIRECT',
      upiPaidMarkedAt: { not: null },
      upiConfirmedAt: null,
      event: { paymentMode: 'UPI_DIRECT', date: { gte: new Date(t - DAY_MS), lte: new Date(t + 2 * DAY_MS) } },
    },
    select: {
      status: true,
      paymentMethod: true,
      expiresAt: true,
      upiPaidMarkedAt: true,
      upiConfirmedAt: true,
      event: { select: { id: true, title: true, date: true, startTime: true, organiser: { select: { userId: true } } } },
    },
    take: UPI_REMINDER_BATCH * 5,
  })
  const byEvent = new Map<string, { count: number; event: (typeof awaiting)[number]['event'] }>()
  for (const b of awaiting) {
    if (!isAwaitingOrganiserConfirm(b)) continue
    const e = byEvent.get(b.event.id) ?? { count: 0, event: b.event }
    e.count++
    byEvent.set(b.event.id, e)
  }
  let organisers = 0
  for (const { count, event } of byEvent.values()) {
    const organiserUserId = event.organiser?.userId
    if (!organiserUserId) continue
    if (!shouldRemindOrganiserToConfirm(eventStartAt(event), count, t)) continue
    await sendPushToUser(organiserUserId, buildUpiConfirmReminderPush({ count, eventTitle: event.title, eventId: event.id }))
    organisers++
  }
  return { audience, organisers }
}
