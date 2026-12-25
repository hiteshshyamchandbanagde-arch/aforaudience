import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { sendPushToUser } from '@/lib/push'
import { getEventEndDateTime } from '@/lib/eventTime'
import { shouldAutoNoShow } from '@/lib/pay-at-entry'
import { expireDirectPayBookings } from '@/lib/venue-direct-pay.server'
import { expireDirectPayPerformances } from '@/lib/performance-direct-pay.server'
import { sendAudienceUpiReminders } from '@/lib/audience-upi.server'
import { retryOwedRefunds } from '@/lib/refund-owed.server'
import { isCronAuthorized } from '@/lib/cron-auth'
import { venueLostAutoCancelPass } from '@/lib/venue-lost-auto-cancel.server'
import { doorReleasePass, doorReminderPass } from '@/lib/door-release.server'
import { overlapNoAnswerPass } from '@/lib/artist-overlap.server'

// D1 (Hitesh, 8 Nov) - automatic no-show pass, run from this existing
// cron: a CONFIRMED booking still RESERVED (not checked in) 24 h after the
// event's end becomes NO_SHOW. Look-back is capped so one run stays small;
// read paths also compute this lazily (effectiveAttendance) so a missed
// run never shows a stale "Reserved".
const NO_SHOW_LOOKBACK_DAYS = 14

// Batch 3 item 3 (24 Dec 2026) - every pass reads at most CRON_BATCH rows per
// run (the job runs every 15 min, so a backlog drains over a few runs), and
// every pass has its own try/catch so one failing pass never stops the others.
const CRON_BATCH = 200

async function autoNoShowPass(now: Date): Promise<number> {
  const floor = new Date(now.getTime() - NO_SHOW_LOOKBACK_DAYS * 24 * 60 * 60 * 1000)
  const candidates = await prisma.booking.findMany({
    where: {
      status: 'CONFIRMED',
      attendance: 'RESERVED',
      checkedInAt: null,
      event: { date: { gte: floor, lte: now } },
    },
    orderBy: { createdAt: 'asc' },
    take: CRON_BATCH,
    select: {
      id: true,
      status: true,
      attendance: true,
      checkedInAt: true,
      event: { select: { date: true, startTime: true, endTime: true } },
    },
  })
  const ids = candidates.filter((b) => shouldAutoNoShow(b, b.event, now)).map((b) => b.id)
  if (ids.length === 0) return 0
  const res = await prisma.booking.updateMany({
    where: { id: { in: ids }, attendance: 'RESERVED', checkedInAt: null },
    data: { attendance: 'NO_SHOW' },
  })
  return res.count
}

// Reputation epic §5 - post-show rating prompt. Runs on a schedule (see
// vercel.json crons) rather than a per-event timer, since Vercel has no
// built-in "run this once at instant X" primitive - polling on an
// interval and checking ratingPromptSentAt for idempotency is the
// standard pattern for this.
//
// Window: fires for any checked-in booking whose event ended within the
// last CATCH_UP_HOURS and hasn't been prompted yet. The catch-up window
// exists so a deploy hiccup or cron miss doesn't silently skip a whole
// batch of prompts - but it's capped so a booking from weeks ago never
// gets a stale "how was the show" push if this job was down for a while.
const CATCH_UP_HOURS = 6

async function ratingPromptPass(now: Date): Promise<{ checked: number; sent: number }> {
  const catchUpFloor = new Date(now.getTime() - CATCH_UP_HOURS * 60 * 60 * 1000)

  // Can't filter "event has ended" directly in SQL since end time is
  // derived from date + endTime string, not a stored DateTime - so pull
  // candidates by a loose date bound, then filter precisely in code.
  const candidates = await prisma.booking.findMany({
    where: {
      status: 'CONFIRMED',
      checkedInAt: { not: null },
      ratingPromptSentAt: null,
      event: { date: { gte: new Date(catchUpFloor.getTime() - 24 * 60 * 60 * 1000), lte: now } },
    },
    orderBy: { createdAt: 'asc' },
    take: CRON_BATCH,
    select: {
      id: true,
      userId: true,
      event: { select: { id: true, title: true, date: true, startTime: true, endTime: true } },
    },
  })

  let sent = 0
  const sentIds: string[] = []

  for (const booking of candidates) {
    const endsAt = getEventEndDateTime(booking.event)
    if (endsAt > now || endsAt < catchUpFloor) continue

    await sendPushToUser(booking.userId, {
      title: 'How was the show?',
      body: `Rate ${booking.event.title} - rating a performer gets you early word on their next show.`,
      url: `/events/${booking.event.id}/rate`,
    })
    sentIds.push(booking.id)
    sent++
  }

  if (sentIds.length > 0) {
    await prisma.booking.updateMany({
      where: { id: { in: sentIds } },
      data: { ratingPromptSentAt: now },
    })
  }
  return { checked: candidates.length, sent }
}

export async function GET(req: Request) {
  // Batch 1 item 3 - refused when CRON_SECRET is missing or wrong (local dev excepted).
  if (!isCronAuthorized(req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const now = new Date()
    // Batch 3 item 3 - the rating pass has its own failure domain too.
    let checked = 0
    let sent = 0
    try {
      ;({ checked, sent } = await ratingPromptPass(now))
    } catch (err) {
      console.error('[cron] rating prompt pass failed', err)
    }

    // D1 - separate failure domain: a no-show pass error never hides the
    // rating-prompt result above.
    let noShows = 0
    try {
      noShows = await autoNoShowPass(now)
    } catch (err) {
      console.error('[cron] auto no-show pass failed', err)
    }

    // D2 - direct-payment venue bookings waiting > 48 h expire (slot released).
    let directPayExpired = 0
    try {
      directPayExpired = await expireDirectPayBookings({}, now, CRON_BATCH)
    } catch (err) {
      console.error('[cron] direct-pay expiry pass failed', err)
    }

    // D3 - direct-payment performance fees / buy-ins waiting > 48 h expire
    // (lineup slot released the same way an artist cancel releases it).
    let performanceDirectPayExpired = 0
    try {
      performanceDirectPayExpired = await expireDirectPayPerformances({}, now, CRON_BATCH)
    } catch (err) {
      console.error('[cron] performance direct-pay expiry pass failed', err)
    }

    // GEN-2612-022 - audience UPI reminders (pay at ~15 min left; organiser
    // confirm 1 h before start). No-op while AUDIENCE_UPI is OFF.
    let upiReminders = { audience: 0, organisers: 0 }
    try {
      upiReminders = await sendAudienceUpiReminders(now)
    } catch (err) {
      console.error('[cron] audience UPI reminder pass failed', err)
    }

    // R2 fix (22 Dec) - owed Razorpay OAuth refunds (FAILED, e.g. balance
    // too low) retried hourly per row, capped at 72 tries. No-op while
    // RAZORPAY_CONNECT is OFF.
    let refundRetries: Awaited<ReturnType<typeof retryOwedRefunds>> = { tickets: {}, venue: {} }
    try {
      refundRetries = await retryOwedRefunds(now)
    } catch (err) {
      console.error('[cron] owed refund retry pass failed', err)
    }

    // B4 C (23 Dec) - venue lost and not replaced: remind the organiser 3
    // and 1 day before, then auto-cancel through the organiser's cancel code.
    let venueLostAutoCancel = { cancelled: 0, reminded: 0, blocked: 0 }
    try {
      venueLostAutoCancel = await venueLostAutoCancelPass(now)
    } catch (err) {
      console.error('[cron] venue-lost auto-cancel pass failed', err)
    }

    // Batch 3 item 2 (23 Dec) - unpaid pay-at-door seats released 30 min
    // before the start: written down here with one push per holder and guest
    // (reads and the booking API already treat a due booking as released).
    let doorRelease = { released: 0, pushes: 0 }
    try {
      doorRelease = await doorReleasePass(now, CRON_BATCH)
    } catch (err) {
      console.error('[cron] door release pass failed', err)
    }

    // Batch 3 item 2 - day-of-show reminder for unpaid pay-at-door bookings.
    let doorReminders = 0
    try {
      doorReminders = await doorReminderPass(now, CRON_BATCH)
    } catch (err) {
      console.error('[cron] door reminder pass failed', err)
    }

    // Batch 4 B - overlap requests with no answer in time: one push each.
    let overlapNoAnswer = 0
    try {
      overlapNoAnswer = await overlapNoAnswerPass(prisma, sendPushToUser, now, CRON_BATCH)
    } catch (err) {
      console.error('[cron] overlap no-answer pass failed', err)
    }

    return NextResponse.json({ checked, sent, doorRelease, doorReminders, overlapNoAnswer, noShows, directPayExpired, performanceDirectPayExpired, upiReminders, refundRetries, venueLostAutoCancel })
  } catch (err) {
    console.error('[cron] post-show-rating-prompts failed', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
