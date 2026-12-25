import { isAlreadyDraft } from '@/lib/edit-save-publish'
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { resolveArtistPaymentMode } from '@/lib/artist-payment-mode'
import { getConnectionView } from '@/lib/razorpay-oauth.server'
import prisma from '@/lib/prisma'
import { PUBLIC_LINEUP_WHERE, publicLineup } from '@/lib/public-lineup'
import { PUBLIC_ARTIST_SELECT, PUBLIC_EVENT_OMIT, PUBLIC_LINEUP_SELECT, PUBLIC_ORGANISER_SELECT, PUBLIC_USER_SELECT, PUBLIC_VENUE_SELECT, toPublicLineupRow } from '@/lib/public-select'
import { checkEventLimits } from '@/lib/event-limits'
import { loadVenueSeatCapacity } from '@/lib/event-limits.server'
import { notifyFollowersOfNewEvent } from '@/lib/follow'
import { parseAmount } from '@/lib/money-validation'
import { requirePhoneVerification } from '@/lib/verification'
import { getPlatformSettings, getPaidBookingsEnabled } from '@/lib/platform-settings'
import { PAID_BOOKINGS_DISABLED, PAID_TICKETS_COMING_SOON_MESSAGE, requestsPaidTickets } from '@/lib/paid-bookings'
import { resolveEventPaymentMode } from '@/lib/pay-at-entry'
import { oauthOnlineModeAllowed } from '@/lib/razorpay-oauth-payments.server'
import { resolveAudienceUpiMode } from '@/lib/audience-upi'
import { EVENT_TERMS_CHECKLIST_KEYS, SPECIAL_NOTES_MAX_LENGTH } from '@/lib/event-terms'
import { isTourStopBookable, recomputeTourStatus } from '@/lib/tours'
import { EVENT_HAS_COMMITMENTS, SUPPORT_EMAIL } from '@/lib/event-cancellation'
import { loadUnpublishBlockers } from '@/lib/event-cancellation.server'
import { isFlagOn } from '@/lib/feature-flags'
import { sendPushToRole, notifyAfterResponse } from '@/lib/push'
import { buildNotePendingAdminMessage, isNewPendingNote } from '@/lib/event-note-review'
import { pendingHireUpdate } from '@/lib/venue-hire-snapshot'
import { backfillAgreedSchedule, eventHasBookings, eventSchedule, notifyScheduleChange, planScheduleChange } from '@/lib/schedule-change.server'
import { earlierStartGate, scheduleChangeKind, scheduleChangedAtData, scheduleRefundGate, venueMovePending } from '@/lib/venue-change-refund'
import { changedScheduleFields, venueEditDecision, venueEditLockState, reapprovalFields, reapprovalConfirmBody } from '@/lib/venue-edit-lock'
import { loadReapprovalRows, reapprovalSlotConflict, applyReapproval, notifyReapproval, assertVenueStillUnpaid, assertAllReapproved, VenuePaidLockedError, VENUE_LOCK_SELECT, type ReapprovalRow } from '@/lib/venue-reapproval.server'
import { SLOT_TAKEN_MESSAGE } from '@/lib/venue-slot'
import { formatINR } from '@/lib/money-display'
import { eventStartInstant } from '@/lib/refund-policy'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const event = await prisma.event.findUnique({
      where: { id },
      omit: PUBLIC_EVENT_OMIT,
      include: {
        venue: { select: PUBLIC_VENUE_SELECT },
        organiser: { select: { ...PUBLIC_ORGANISER_SELECT, user: { select: { ...PUBLIC_USER_SELECT, isSuspended: true } } } },
        panelists: { where: { status: 'ACCEPTED' }, orderBy: { order: 'asc' }, select: { id: true, name: true, bio: true, photoUrl: true, order: true } },
        // Tour by Organiser (12 Aug) - surfaced so an artist applying for
        // an open slot sees full Tour context (headliner, tour name) per
        // Hitesh's explicit call, not a bare/anonymous event listing.
        tour: { select: { id: true, title: true, subject: true, slug: true } },
        lineup: {
          where: PUBLIC_LINEUP_WHERE,
          select: { ...PUBLIC_LINEUP_SELECT, artist: { select: PUBLIC_ARTIST_SELECT } },
          orderBy: { slot: 'asc' },
        },
      },
    })

    // H3 - same suspension gate as the public listing (GET /api/events),
    // applied here too so a direct/bookmarked link doesn't bypass it.
    if (!event || event.status !== 'APPROVED' || event.organiser.user.isSuspended) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    // P0 (24 Dec) - the suspension flag was only needed for the gate above.
    const { user: organiserUser, ...organiser } = event.organiser
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { isSuspended, ...publicOrganiserUser } = organiserUser
    return NextResponse.json({ ...event, organiser: { ...organiser, user: publicOrganiserUser }, lineup: publicLineup(event.lineup).map(toPublicLineupRow) })
  } catch (err) {
    console.error('Error fetching event:', err)
    return NextResponse.json({ error: 'Failed to fetch event' }, { status: 500 })
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const event = await prisma.event.findUnique({ where: { id } })
    if (!event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    // Past events are historical record, not a draft to keep tweaking -
    // editing ticket price/seats/lineup after the fact risks drifting
    // out of sync with bookings/payouts already settled against the old
    // values. Hitesh's explicit call (session 60): COMPLETED events
    // should be read-only. "Duplicate event" (not yet built - see
    // Feedback s60-duplicate-event-feature) is the intended path for
    // reusing a past event's setup instead.
    if (event.status === 'COMPLETED') {
      return NextResponse.json({ error: 'This event has ended and can no longer be edited.' }, { status: 403 })
    }

    if (user.role !== 'ADMIN') {
      const organiser = await prisma.organiser.findUnique({ where: { id: event.organiserId } })
      if (!organiser || organiser.userId !== user.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      if (!organiser.isApproved) {
        return NextResponse.json({ error: 'Your Organiser account is still pending approval' }, { status: 403 })
      }
    }

    const body = await req.json()
    const {
      title, description, type, date, startTime, endTime,
      isFree, ticketPrice, totalSeats, dresscode, vibe, surpriseAct, publish, plusOnesRequired, plusOneAudienceOnly,
      defaultCompensationType, defaultFeeAmount, defaultBuyInAmount, ticketTiers, artistPaymentMode,
      isCompetitionShow, competitionPrizeFirst, competitionPrizeSecond, competitionPrizeThird,
      audienceVoteWeight, panelistVoteWeight, celebrityVoteWeight,
      termsChecklist, specialNotes, ageLimit, paymentMode,
      openSlotCount, slotDuration, applicationDeadline,
    } = body

    // Batch 3 item 1 (decided 23 Dec) - a paid venue booking (confirmed,
    // paid online, or marked as paid) locks date, start, end and venue:
    // 409 VENUE_PAID_LOCKED before anything is written. A re-sent unchanged
    // value is not a change; a cancelled booking never locks. Accepted but
    // not paid: confirm first (below, with the refund offer in one popup),
    // then the booking goes back to the owner in the same transaction.
    const venueLockRows = await prisma.venueBooking.findMany({
      where: { eventId: id },
      select: VENUE_LOCK_SELECT,
    })
    const scheduleFields = changedScheduleFields(event, { date, startTime, endTime, nextVenueId: body?.nextVenueId })
    const venueLock = venueEditDecision(venueEditLockState(venueLockRows), scheduleFields, body?.confirmVenueReapproval === true)
    if (venueLock.kind === 'locked') return NextResponse.json(venueLock.body, { status: venueLock.status })

    // Batch 4 C item 2 (25 Dec) - once someone has booked (ticket or lineup
    // slot), the start can't move earlier than the CURRENT start: 409
    // EARLIER_START_BLOCKED before anything is written. A re-sent unchanged
    // value is fine; the end time stays free.
    if (date || startTime) {
      const currentStart = eventStartInstant(event.date, event.startTime)
      const nextStart = eventStartInstant(date ? new Date(date) : event.date, startTime || event.startTime)
      if (nextStart.getTime() < currentStart.getTime()) {
        const earlier = earlierStartGate({ currentStart, nextStart, booked: await eventHasBookings(id, new Date()) })
        if (earlier) return NextResponse.json(earlier, { status: 409 })
      }
    }

    // Competition show - prize fields only kept when isCompetitionShow is
    // (or remains) true, same as before. Panelists/celebrity (§8, session
    // 57, Accept-to-Appear) are no longer handled by this route at all -
    // see the comment at the write site below.
    const resolvedIsCompetitionShow = isCompetitionShow !== undefined ? Boolean(isCompetitionShow) : event.isCompetitionShow

    // FEAT-2608-045 - specialNotes only re-enters review when it actually
    // changes. Same text resubmitted (or the field simply not present in
    // this PATCH) leaves an already-APPROVED note alone - only a genuine
    // edit resets to PENDING, per the standing rule that a bland approved
    // note can't be quietly swapped for something that shouldn't be
    // there. Clearing the field entirely drops status back to NONE
    // (nothing left to review) and wipes any prior rejection reason.
    let specialNotesUpdate: Record<string, unknown> | undefined
    let noteChanged = false
    if (specialNotes !== undefined) {
      const trimmed = specialNotes ? String(specialNotes).trim().slice(0, SPECIAL_NOTES_MAX_LENGTH) : ''
      const changed = trimmed !== (event.specialNotes || '')
      noteChanged = changed
      specialNotesUpdate = {
        specialNotes: trimmed || null,
        specialNotesStatus: !trimmed ? 'NONE' : changed ? 'PENDING' : event.specialNotesStatus,
        specialNotesRejectionReason: !trimmed || changed ? null : event.specialNotesRejectionReason,
        specialNotesReviewedAt: !trimmed || changed ? null : event.specialNotesReviewedAt,
      }
    }

    // Forward-window cap (Feedback cms9ynuxi, 2 Aug) - same rule as
    // event creation, applied here only when `date` is actually being
    // changed (an untouched date on an existing far-future event isn't
    // re-validated on every unrelated edit - pre-existing events aren't
    // retroactively broken by this). No backdating check exists on this
    // route today either way - that's a separate pre-existing gap, not
    // touched here, logged separately.
    if (date) {
      const candidateDate = new Date(date)
      if (!Number.isNaN(candidateDate.getTime())) {
        const { eventCreationWindowMonths } = await getPlatformSettings()
        const maxAllowedDate = new Date()
        maxAllowedDate.setMonth(maxAllowedDate.getMonth() + eventCreationWindowMonths)
        if (candidateDate.getTime() > maxAllowedDate.getTime()) {
          return NextResponse.json(
            {
              error: `Events can only be scheduled up to ${eventCreationWindowMonths} months out. For a later date, reach out to the AforAudience team via the feedback/support widget.`,
            },
            { status: 400 }
          )
        }
      }
    }


    // Audience Choice vote weights (§6, session 58) - organiser override,
    // all three or none (avoids a partial write leaving weights that
    // don't sum to 100). null clears back to following the platform
    // default. Validated here, same guardrails as the platform-default
    // setter (setAudienceChoiceWeightDefaults).
    const hasVoteWeights = audienceVoteWeight !== undefined || panelistVoteWeight !== undefined || celebrityVoteWeight !== undefined
    let voteWeightsUpdate: { audienceVoteWeight: number | null; panelistVoteWeight: number | null; celebrityVoteWeight: number | null } | undefined
    if (hasVoteWeights) {
      const allNull = audienceVoteWeight === null && panelistVoteWeight === null && celebrityVoteWeight === null
      if (allNull) {
        voteWeightsUpdate = { audienceVoteWeight: null, panelistVoteWeight: null, celebrityVoteWeight: null }
      } else {
        const a = Number(audienceVoteWeight)
        const p = Number(panelistVoteWeight)
        const c = Number(celebrityVoteWeight)
        if (![a, p, c].every((n) => Number.isInteger(n) && n >= 0)) {
          return NextResponse.json({ error: 'Vote weights must be non-negative integers' }, { status: 400 })
        }
        if (a + p + c !== 100) {
          return NextResponse.json({ error: 'Vote weights must sum to 100' }, { status: 400 })
        }
        if (a < 50) {
          return NextResponse.json({ error: 'Audience weight must be at least 50 (Audience Choice floor, per design)' }, { status: 400 })
        }
        voteWeightsUpdate = { audienceVoteWeight: a, panelistVoteWeight: p, celebrityVoteWeight: c }
      }
    }

    // S1a - "paid bookings" master switch: while it is off, refuse an
    // ONLINE ticket price above 0 on the server (UI hiding is not enough).
    // D1 - PAY_AT_ENTRY prices are allowed. Only resolved when the body
    // touches pricing or the mode, so a publish-only PATCH is unaffected.
    // A priced edit with no mode keeps the event's current paid mode.
    let paymentModeUpdate: { paymentMode: 'FREE' | 'PAY_AT_ENTRY' | 'ONLINE' | 'UPI_DIRECT' } | Record<string, never> = {}
    if (
      paymentMode !== undefined || isFree !== undefined ||
      ticketPrice !== undefined || ticketTiers !== undefined
    ) {
      const pricedRequest = requestsPaidTickets({ isFree, ticketPrice, ticketTiers })
      const requestedMode =
        paymentMode !== undefined
          ? paymentMode
          : pricedRequest && event.paymentMode !== 'FREE'
            ? event.paymentMode
            : undefined
      // GEN-2612-022 - UPI_DIRECT needs the flag + the organiser's UPI ID
      // (an event already UPI_DIRECT keeps it); other modes unchanged.
      const upiOrg =
        requestedMode === 'UPI_DIRECT'
          ? await prisma.organiser.findUnique({ where: { id: event.organiserId }, select: { upiId: true } })
          : null
      const modeResult =
        resolveAudienceUpiMode(requestedMode, pricedRequest, isFlagOn('AUDIENCE_UPI'), upiOrg?.upiId, event.paymentMode) ??
        resolveEventPaymentMode(
          requestedMode,
          pricedRequest,
          // R2 / GEN-2612-014 - ONLINE also allowed for a connected organiser (flag RAZORPAY_CONNECT).
          (await getPaidBookingsEnabled()) || (requestedMode === 'ONLINE' && (await oauthOnlineModeAllowed(event.organiserId)))
        )
      if (!modeResult.ok) {
        return NextResponse.json(
          modeResult.status === 403
            ? { error: PAID_TICKETS_COMING_SOON_MESSAGE, code: PAID_BOOKINGS_DISABLED }
            : modeResult.body,
          { status: modeResult.status }
        )
      }
      // Only store FREE when the body really says free/unpriced pricing,
      // not when it merely omits a price on an already-priced event.
      if (pricedRequest || paymentMode !== undefined || isFree === true) {
        paymentModeUpdate = { paymentMode: modeResult.mode }
      }
    }

    // §9.2 (26 Jul) - Edit Event previously had no ticketTiers handling at
    // all, meaning a Numbered-venue event's per-section pricing could only
    // ever be set once, at creation - editing it fell back to a plain
    // ticketPrice field that doesn't apply to tiered venues. Same bounds
    // as POST /api/events.
    const MAX_EVENT_SEATS_EDIT = 100_000
    if (Array.isArray(ticketTiers)) {
      for (const t of ticketTiers) {
        if (!t?.sectionName) continue
        const tierSeats = Number(t.totalSeats)
        if (Number.isFinite(tierSeats) && (!Number.isInteger(tierSeats) || tierSeats > MAX_EVENT_SEATS_EDIT)) {
          return NextResponse.json({ error: `Each section's seat count must be a whole number up to ${MAX_EVENT_SEATS_EDIT.toLocaleString('en-IN')}.` }, { status: 400 })
        }
      }
    }
    // BUG-2612-020 - same limits as POST /api/events: seats within the
    // venue's capacity (1..10,000 with no venue), ₹0..₹50,000 per ticket.
    // Only the fields this edit sends are checked, so saving an unrelated
    // field never trips on an event saved before the limits existed.
    const limitError = checkEventLimits({
      totalSeats,
      venueCapacity: totalSeats !== undefined && totalSeats !== null && totalSeats !== '' ? await loadVenueSeatCapacity(event.venueId) : null,
      isFree: isFree !== undefined ? Boolean(isFree) : event.isFree,
      ticketPrice,
      tierPrices: Array.isArray(ticketTiers) ? ticketTiers.filter((t: any) => t?.sectionName).map((t: any) => t.price) : [],
    })
    if (limitError) {
      return NextResponse.json({ error: limitError.message, code: limitError.code, field: limitError.field, limit: limitError.limit }, { status: 400 })
    }
    const validTiers = Array.isArray(ticketTiers)
      ? ticketTiers.filter((t: any) => t?.sectionName && Number(t.price) >= 0 && Number(t.totalSeats) > 0)
      : []

    // §4.5 suggestion #1: same rule as event creation - an event with a
    // venue can't go fully live until that venue's booking is actually
    // confirmed. Unlike creation, this event may already have a CONFIRMED
    // booking by the time it's edited (the Organiser saved as draft first,
    // the Venue Owner confirmed in the meantime, now they're publishing) -
    // so this checks the real current booking state rather than assuming.
    let resolvedStatus: string | undefined
    if (publish !== undefined) {
      // BUG-2612-054 - a cancelled event stays cancelled (tickets, venue and
      // artists were already released and told).
      if (event.status === 'CANCELLED') {
        return NextResponse.json({ error: 'This event was cancelled and can no longer be published or unpublished.', code: 'EVENT_CANCELLED' }, { status: 400 })
      }
      if (publish) {
        const verifyError = await requirePhoneVerification(user, 'publishing this event')
        if (verifyError) return verifyError

        // GEN-2608-040 (15 Aug) - same requirement as POST /api/events:
        // a paid event can't publish with no price anywhere. Resolves
        // against the FINAL effective state (this PATCH's fields where
        // provided, existing event/DB values otherwise), since a
        // publish-only PATCH often resends neither isFree, ticketPrice,
        // nor ticketTiers at all.
        const effectiveIsFree = isFree !== undefined ? Boolean(isFree) : event.isFree
        if (!effectiveIsFree) {
          const effectiveHasTierPricing = ticketTiers !== undefined
            ? validTiers.length > 0
            : (await prisma.ticketTier.count({ where: { eventId: id } })) > 0
          const effectiveTicketPrice = ticketPrice !== undefined ? ticketPrice : event.ticketPrice
          if (!effectiveHasTierPricing && (effectiveTicketPrice === undefined || effectiveTicketPrice === null)) {
            return NextResponse.json(
              { error: 'A ticket price is required before publishing a paid event. Set a price, add priced sections, or mark the event as free.' },
              { status: 400 }
            )
          }
        }
      }
      if (!publish && isAlreadyDraft(event.status)) {
        // B6 item 1 - "Save as Draft" on a draft is a plain save, not an
        // unpublish: no blocker check, status stays DRAFT.
        resolvedStatus = undefined
      } else if (!publish) {
        // BUG-2612-054 A - Unpublish used to hide a sold event silently.
        // With live tickets, an active venue booking or approved artists,
        // refuse and say what is attached (the UI offers Cancel event or
        // support instead). Ships ON, not behind a flag.
        const blockers = await loadUnpublishBlockers(event.id)
        if (blockers.blocked) {
          return NextResponse.json(
            {
              error: 'This event has tickets, a venue booking or artists attached. Unpublishing would hide it without telling them.',
              code: EVENT_HAS_COMMITMENTS,
              blockers,
              cancelEventEnabled: isFlagOn('CANCEL_EVENT'),
              supportEmail: SUPPORT_EMAIL,
            },
            { status: 409 }
          )
        }
        resolvedStatus = 'DRAFT'
      } else if (!event.venueId) {
        return NextResponse.json({ error: 'A venue must be attached before publishing. Save as a draft to continue without one.' }, { status: 400 })
      } else if (event.category === 'TOUR_STOP') {
        // Tour by Organiser (12 Aug) - a Tour stop can't go bookable
        // while any of ITS OWN fixed-lineup artists still has a
        // pending consent invite (scoped to this stop's lineup only,
        // so another stop's outstanding invite never blocks this one).
        const bookable = await isTourStopBookable(event.id)
        if (!bookable.ok) {
          return NextResponse.json(
            { error: `This Tour stop can't be published until every listed artist confirms. Still waiting on ${bookable.pendingArtistIds.length} artist(s).` },
            { status: 400 }
          )
        }
        const confirmedBooking = await prisma.venueBooking.findFirst({
          where: { eventId: event.id, venueId: event.venueId, status: 'CONFIRMED' },
        })
        resolvedStatus = confirmedBooking ? 'APPROVED' : 'PENDING_APPROVAL'
      } else {
        const confirmedBooking = await prisma.venueBooking.findFirst({
          where: { eventId: event.id, venueId: event.venueId, status: 'CONFIRMED' },
        })
        resolvedStatus = confirmedBooking ? 'APPROVED' : 'PENDING_APPROVAL'
      }
    }

    // Validation-gap cluster fix (design.md §9.2, 26 Jul) - same as
    // POST /api/events: Paid-fee had no bound and could be blank at
    // Publish. `publish` here can be undefined (a non-publish-toggling
    // edit) - only enforce "required" when this save is actually
    // publishing, same rule as POST.
    let feeAmountValue: number | null = null
    let buyInAmountValue: number | null = null
    // B5 - how artists pay the buy-in. Sent only when the terms are sent;
    // not sent = unchanged; a non-Buy-in clears it.
    let artistModeValue: string | null | undefined = undefined
    if (artistPaymentMode !== undefined || (defaultCompensationType !== undefined && defaultCompensationType !== 'BUY_IN')) {
      const check = resolveArtistPaymentMode({
        compensationType: defaultCompensationType ?? event.defaultCompensationType,
        requested: artistPaymentMode,
        organiserConnected: artistPaymentMode === 'ONLINE' && (await getConnectionView(event.organiserId)).status === 'CONNECTED',
      })
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 })
      artistModeValue = check.value
    }
    if (defaultCompensationType !== undefined && ['PAID', 'FREE', 'BUY_IN'].includes(defaultCompensationType)) {
      const feeCheck = parseAmount(defaultFeeAmount, {
        label: 'Fee per artist',
        required: publish === true && defaultCompensationType === 'PAID',
        allowZero: true,
      })
      if (!feeCheck.ok) {
        return NextResponse.json({ error: feeCheck.error }, { status: 400 })
      }
      feeAmountValue = feeCheck.value
      const buyInCheck = parseAmount(defaultBuyInAmount, {
        label: 'Buy-in amount',
        required: publish === true && defaultCompensationType === 'BUY_IN',
        allowZero: true,
      })
      if (!buyInCheck.ok) {
        return NextResponse.json({ error: buyInCheck.error }, { status: 400 })
      }
      buyInAmountValue = buyInCheck.value
    }

    // B4 part 2 (23 Dec) - date or time changed: a 30+ min move offers
    // CONFIRMED holders a full refund (fee incl.). The organiser confirms
    // first (409 SCHEDULE_REFUND_CONFIRM with the count and up to ₹X);
    // older bookings get the OLD values as agreed in the same transaction.
    const changeAt = new Date()
    const newDate = date ? new Date(date) : event.date
    const newStartTime = startTime || event.startTime
    // Batch 2 (24 Dec) - the edit page sends `nextVenueId` when the same
    // save also moves the event to another venue (its POST /api/venue-bookings
    // follows). The confirm then covers date/time AND city in one popup, and
    // the venue request sends the one push for both, so this PATCH does not.
    const venueMove = venueMovePending(event, body?.nextVenueId)
    const schedulePlan = ((date || startTime) || venueMove) && event.status !== 'DRAFT'
      ? await (async () => {
          const old = await eventSchedule(event)
          const nextCity = venueMove ? (await eventSchedule({ ...event, venueId: body.nextVenueId })).city : old.city
          return planScheduleChange(id, old, { startAt: eventStartInstant(newDate, newStartTime), city: nextCity }, changeAt)
        })()
      : null
    const scheduleGate = scheduleRefundGate(schedulePlan, body?.confirmScheduleRefund, formatINR)
    // Batch 3 item 1 - accepted, not paid: one popup says both things (the
    // re-approval warning and, if any, the holders' refund offer); nothing
    // is saved until the organiser says yes to it.
    const reapproveFields = venueLock.kind === 'confirm' || venueLock.kind === 'reapprove' ? reapprovalFields(venueLock.fields) : []
    if (venueLock.kind === 'confirm' && reapproveFields.length > 0) {
      return NextResponse.json(reapprovalConfirmBody(reapproveFields, scheduleGate), { status: 409 })
    }
    if (scheduleGate) return NextResponse.json(scheduleGate, { status: 409 })
    // The new slot must not overlap a confirmed booking at the same venue.
    const newEndTime = endTime || event.endTime
    let reapprovalRows: ReapprovalRow[] = []
    if (venueLock.kind === 'reapprove' && reapproveFields.length > 0) {
      reapprovalRows = await loadReapprovalRows(id)
      const clash = await reapprovalSlotConflict(reapprovalRows, { date: newDate, startTime: newStartTime, endTime: newEndTime })
      if (clash) return NextResponse.json({ error: SLOT_TAKEN_MESSAGE, code: 'SLOT_TAKEN' }, { status: 409 })
    }
    // What THIS save changes (date/time only; the city moves with the venue request).
    const ownScheduleKind = schedulePlan ? scheduleChangeKind(schedulePlan.old, { ...schedulePlan.next, city: schedulePlan.old.city }) : 'none'

    let reapprovedIds: string[] = []
    const updated = await prisma.$transaction(async (tx: any) => {
    if (schedulePlan && schedulePlan.kind !== 'none') await backfillAgreedSchedule(tx, id, schedulePlan.old)
    // Batch 3 part C item 2 - a venue paid (or accepted and paid) since the
    // check above wins: re-read under the row lock, refuse the whole save
    // (the throw rolls the backfill above back too).
    await assertVenueStillUnpaid(tx, id, scheduleFields)
    const saved = await tx.event.update({
      where: { id },
      data: {
        // FIX-1 B (24 Dec 2026): stamp only a change that opens the offer.
        ...scheduleChangedAtData(ownScheduleKind, changeAt),
        ...(title && { title }),
        ...(description && { description }),
        ...(type && { type }),
        ...(date && { date: new Date(date) }),
        ...(startTime && { startTime }),
        ...(endTime && { endTime }),
        ...(isFree !== undefined && { isFree: Boolean(isFree) }),
        ...paymentModeUpdate,
        ...(ticketPrice !== undefined && {
          // Kept for backward compat with anything still reading the flat
          // price directly - null once per-section tiers are in play,
          // same convention as POST /api/events (no single price to show).
          ticketPrice: isFree || validTiers.length > 0 ? null : ticketPrice ? parseFloat(ticketPrice) : null,
        }),
        ...(totalSeats && { totalSeats: parseInt(totalSeats) }),
        ...(dresscode !== undefined && { dresscode }),
        ...(vibe !== undefined && { vibe }),
        ...(surpriseAct !== undefined && { surpriseAct: Boolean(surpriseAct) }),
        ...(plusOnesRequired !== undefined && Number(plusOnesRequired) >= 0 && Number(plusOnesRequired) <= 20 && {
          plusOnesRequired: parseInt(plusOnesRequired),
        }),
        // BUG-2612-017 rule 3 - a real boolean only. Turning it on later
        // never removes existing pledges; confirmPlusOne applies it to new ones.
        ...(typeof plusOneAudienceOnly === 'boolean' && { plusOneAudienceOnly }),
        ...(defaultCompensationType !== undefined && ['PAID', 'FREE', 'BUY_IN'].includes(defaultCompensationType) && {
          defaultCompensationType,
          defaultFeeAmount: defaultCompensationType === 'PAID' ? feeAmountValue : null,
          defaultBuyInAmount: defaultCompensationType === 'BUY_IN' ? buyInAmountValue : null,
        }),
        ...(artistModeValue !== undefined && {
          artistPaymentMode: artistModeValue,
        }),
        ...(resolvedStatus && { status: resolvedStatus }),
        // Full-replace, same semantics as the seat-map builder's PUT and
        // Venue's zone-price save - the client always sends the complete
        // set of currently-priced sections, not a diff. Only touched when
        // the field is actually present in the body (distinguishes "this
        // PATCH doesn't concern pricing at all" from "clear all tiers").
        // Safe to delete+recreate: bookings resolve a tier by sectionName
        // string match at read time (POST /api/bookings), never by
        // TicketTier.id, so existing bookings are unaffected by new ids.
        ...(ticketTiers !== undefined && {
          ticketTiers: {
            deleteMany: {},
            create: validTiers.map((t: any) => ({
              sectionName: String(t.sectionName),
              level: String(t.level || ''),
              price: parseFloat(t.price),
              totalSeats: parseInt(t.totalSeats),
            })),
          },
        }),
        ...(isCompetitionShow !== undefined && {
          isCompetitionShow: resolvedIsCompetitionShow,
          competitionPrizeFirst: resolvedIsCompetitionShow && competitionPrizeFirst ? String(competitionPrizeFirst).trim().slice(0, 200) : null,
          competitionPrizeSecond: resolvedIsCompetitionShow && competitionPrizeSecond ? String(competitionPrizeSecond).trim().slice(0, 200) : null,
          competitionPrizeThird: resolvedIsCompetitionShow && competitionPrizeThird ? String(competitionPrizeThird).trim().slice(0, 200) : null,
        }),
        ...(voteWeightsUpdate && voteWeightsUpdate),
        // FEAT-2608-045 - termsChecklist full-replace (same pattern as
        // ticketTiers above), server-filtered against the known key list.
        // specialNotesUpdate computed above already encodes the
        // "only reset to PENDING on a genuine change" rule.
        ...(termsChecklist !== undefined && {
          termsChecklist: Array.isArray(termsChecklist)
            ? termsChecklist.filter((k: unknown) => typeof k === 'string' && EVENT_TERMS_CHECKLIST_KEYS.includes(k))
            : [],
        }),
        ...(specialNotesUpdate && specialNotesUpdate),
        ...(ageLimit !== undefined && { ageLimit: ageLimit ? String(ageLimit).trim().slice(0, 60) : null }),
        // Tour by Organiser (12 Aug) - open local/beginner slots, only
        // relevant for TOUR_STOP events but not gated on category here
        // (schema note: no reason to hard-couple them). Same bounds as
        // POST /api/events.
        ...(openSlotCount !== undefined && {
          openSlotCount: openSlotCount === null || openSlotCount === '' ? null : parseInt(openSlotCount),
        }),
        ...(slotDuration !== undefined && {
          slotDuration: slotDuration === null || slotDuration === '' ? null : parseInt(slotDuration),
        }),
        ...(applicationDeadline !== undefined && {
          applicationDeadline: applicationDeadline ? new Date(applicationDeadline) : null,
        }),
        // Panelists/celebrity (§8, session 57) are deliberately NEVER
        // touched by this general event PATCH anymore, even if a client
        // sent a `panelists` field - the old deleteMany+create full-replace
        // would have destroyed real invite/consent state (status, userId,
        // respondedAt) on every unrelated event edit. They're managed
        // exclusively through their own dedicated invite endpoints now:
        // POST/DELETE /api/events/[id]/panelists(/invite) and /celebrities(/invite).
      },
    })
    // Batch 3 item 1 - same transaction: the accepted venue booking goes back
    // to awaiting acceptance with the new dates, hours, rate and amount.
    if (reapprovalRows.length > 0) {
      reapprovedIds = await applyReapproval(tx, reapprovalRows, { date: saved.date, startTime: saved.startTime, endTime: saved.endTime })
      assertAllReapproved(reapprovalRows, reapprovedIds, scheduleFields)
    }
    return saved
    })
    if (reapprovedIds.length > 0) {
      notifyReapproval(reapprovalRows, reapprovedIds, {
        eventTitle: updated.title,
        old: { date: event.date, startTime: event.startTime, endTime: event.endTime },
        next: { date: updated.date, startTime: updated.startTime, endTime: updated.endTime },
      })
    }

    // Batch 3 item 1 - every saved change sends its push exactly once,
    // whatever happens to the venue step: this save pushes its OWN date/time
    // change (city as it is now), and POST /api/venue-bookings pushes only
    // the city move if it succeeds. Before, a pending venue move left the
    // date/time push to the venue request, so a failed or declined venue
    // step (or a same-city venue) meant holders were never told.
    if (schedulePlan && ownScheduleKind !== 'none') {
      const plan = { ...schedulePlan, kind: ownScheduleKind, next: { ...schedulePlan.next, city: schedulePlan.old.city } }
      notifyAfterResponse(async () => {
        await notifyScheduleChange({ eventId: id, eventTitle: updated.title, plan, changedAt: changeAt })
      }, 'schedule-change')
    }

    // BUG-2612-047 - new event times re-price a venue request the owner
    // has not accepted yet. Accepted/confirmed bookings are left alone;
    // both sides see "Event times changed after acceptance" instead.
    if ((startTime || endTime) && (updated.startTime !== event.startTime || updated.endTime !== event.endTime)) {
      const pendingBookings = await prisma.venueBooking.findMany({
        where: { eventId: id, status: 'PENDING', directPayStatus: null },
        include: { venue: { select: { rateType: true, hourlyRate: true, dailyRate: true, minDurationHours: true } } },
      })
      for (const b of pendingBookings) {
        const change = pendingHireUpdate(b, b.venue, updated.startTime, updated.endTime)
        if (change) await prisma.venueBooking.update({ where: { id: b.id }, data: change })
      }
    }

    // Only a genuine DRAFT/PENDING_APPROVAL -> APPROVED transition counts as
    // "new event" - re-saving an already-live event must not re-notify.
    if (resolvedStatus === 'APPROVED' && event.status !== 'APPROVED') {
      notifyFollowersOfNewEvent('ORGANISER', event.organiserId, updated)
      if (event.venueId) notifyFollowersOfNewEvent('VENUE', event.venueId, updated)
    }

    if (event.tourId && resolvedStatus) {
      await recomputeTourStatus(event.tourId)
    }

    // GEN-2612-015 - every new pending special note pings the admins.
    if (isNewPendingNote({ textChanged: noteChanged, statusAfter: updated.specialNotesStatus })) {
      notifyAfterResponse(async () => {
        const org = await prisma.organiser.findUnique({ where: { id: event.organiserId }, select: { orgName: true } })
        await sendPushToRole('ADMIN', buildNotePendingAdminMessage({ eventTitle: updated.title, organiserName: org?.orgName }))
      }, 'note-pending-admin')
    }

    return NextResponse.json(updated)
  } catch (err) {
    // Batch 3 part C item 2 - the save was refused inside its transaction.
    if (err instanceof VenuePaidLockedError) return NextResponse.json(err.body, { status: 409 })
    console.error('Error updating event:', err)
    return NextResponse.json({ error: 'Failed to update event' }, { status: 500 })
  }
}
