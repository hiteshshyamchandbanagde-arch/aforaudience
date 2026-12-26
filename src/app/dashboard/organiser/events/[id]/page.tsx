'use client'

import { REFUND_CHANGED_REASON } from '@/lib/refund-rule'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, use } from 'react'
import Link from 'next/link'
import RatingStars from '@/components/ui/RatingStars'
import { artFormLine } from '@/lib/art-form-label'
import SiteNav from '@/components/SiteNav'
import BackLink from '@/components/BackLink'
import PosterShareCard from '@/components/PosterShareCard'
import { formatEventTimeRange } from '@/lib/eventTime'
import { useToast } from '@/components/Toast'
import { currentPathForVerify, errorWithVerifyAction } from '@/lib/phone-gate'
import BrandLoader from '@/components/BrandLoader'
import DashboardShell from '@/components/DashboardShell'
import Button from '@/components/ui/Button'
import { STATUS_TONE } from '@/lib/statusStyle'
import { formatDate } from '@/lib/format-date'
import { localisedConfirm } from '@/lib/confirm-action-copy'
import { useConfirm, usePrompt } from '@/components/ConfirmDialog'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { waveErrorMessage } from '@/lib/launch-waves-ui'
import { organiserApplicationStatus } from '@/lib/application-status'
import { gigState } from '@/lib/artist-gig-state'
import { venueRefundState, type VenueRefundRow } from '@/lib/venue-refund-line'
import { carryCredit, carryDayLabel, type CarryRow } from '@/lib/buyin-carry'
import { PageTitle } from '@/components/dashboard/PageTitle'
import { formatINR } from '@/lib/money-display'
import { directPayLineKey, payNowHref } from '@/lib/direct-pay-honesty'
import { buyInCancelledLineKey } from '@/lib/buy-in-refund-line'
import { Icon, INLINE_ICON_STYLE } from '@/components/Icon'
import { publicName } from '@/lib/public-name'
import { formatVenueAddress } from '@/lib/venue-address'
import { noteEditUrl } from '@/lib/event-note-review'
import VenueTurnLine from '@/components/dashboard/VenueTurnLine'
import { venueTurnState, venuePendingForPublish, TURN_TONE_TO_STATUS } from '@/lib/venue-turn-state'
import { timesChangedAfterAcceptance } from '@/lib/venue-hire-snapshot'
import { rateMaths } from '@/lib/venue-pending-card'
import { organiserEventView, type RefundSummary } from '@/lib/organiser-event-view'
import { CANCEL_REASON_MAX, CANCEL_REASON_MIN, EVENT_HAS_COMMITMENTS, SUPPORT_EMAIL, type UnpublishBlockers } from '@/lib/event-cancellation'
import { guardSignIn } from '@/lib/sign-in-guard'
import OverlapRequestsPanel, { type OverlapItem } from '@/components/OverlapRequestsPanel'
import OverlapTimeline from '@/components/OverlapTimeline'
import { formatAmPm, isOverlapBlocking, overlapReasonKey } from '@/lib/artist-overlap'

/** B5 - the applicant's photo, or their initial when there is none. */
function ArtistAvatar({ src, name }: { src: string | null; name: string }) {
  const box = { width: 40, height: 40, borderRadius: 'var(--afa-radius-pill)', flexShrink: 0 } as const
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" data-afa-application-photo style={{ ...box, objectFit: 'cover' }} />
  }
  return (
    <span aria-hidden="true" data-afa-application-photo style={{ ...box, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--afa-amber-tint)', color: 'var(--afa-amber)', fontWeight: 700 }}>
      {(name.trim()[0] ?? '?').toUpperCase()}
    </span>
  )
}

interface Application {
  id: string
  message: string
  status: string
  createdAt: string
  artist: { id: string; stageName?: string; genre?: string[]; user: { name: string; displayName: string | null; avatar?: string | null } }
  /** B5 - average audience rating, null when the artist has none yet. */
  artistRating?: { average: number; count: number } | null
}

interface Performance {
  id: string
  slot: number
  duration: number
  artistId: string
  compensationType: 'PAID' | 'FREE' | 'BUY_IN'
  buyInAmount: number | null
  cancelledAt: string | null
  buyInRefundStatus: 'REFUNDED' | 'WALLET_CREDITED' | null
  // 23 Dec B2-C4 - for the application card's payment state.
  cancelledBy?: string | null
  directPayStatus?: string | null
  expiresAt?: string | null
  createdAt?: string | null
  artist: { stageName?: string | null; user: { name: string; displayName: string | null } }
}

interface EventDetail {
  id: string
  title: string
  description: string
  type: string
  status: string
  date: string
  startTime: string
  endTime: string
  isFree: boolean
  ticketPrice: number | null
  ticketTiers?: { id: string; sectionName: string; price: number; totalSeats: number }[]
  totalSeats: number
  availableSeats: number
  dresscode?: string | null
  vibe?: string | null
  surpriseAct: boolean
  defaultCompensationType?: 'PAID' | 'FREE' | 'BUY_IN'
  defaultFeeAmount?: number | null
  defaultBuyInAmount?: number | null
  venue: { id: string; name: string; city: string; address: string; rateType?: string | null; hourlyRate?: number | null; dailyRate?: number | null; minDurationHours?: number | null } | null
  applications: Application[]
  lineup: Performance[]
  // GEN-2612-018 / BUG-2612-047 - createdAt/expiresAt/cancelledBy feed the turn line; the snapshot feeds the hours line.
  venueBooking: {
    id: string; status: string; amount: number; fromDate: string; toDate: string; platformFeeAmount: number | null; directPayStatus?: string | null
    createdAt?: string | null; expiresAt?: string | null; cancelledBy?: string | null; confirmedAt?: string | null
    agreedRateType?: string | null; durationHours?: number | null; snapshotHourlyRate?: number | null
  } | null
  specialNotesStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED'
  specialNotesRejectionReason?: string | null
  // BUG-2612-054 - FLAG_CANCEL_EVENT, read on the server (GET .../owner).
  cancelEventEnabled?: boolean
  /** B4 (23 Dec) - the confirmed venue was cancelled; ticket sales paused. */
  venueLost?: boolean
  ticketsSold?: number
  // B9-11 - confirmed bookings behind ticketsSold (seats), for "1 booking, 3 seats".
  bookingsSold?: number
  // B9-16 - organiser's Razorpay is connected and online pay is on: Buy-ins can be paid online.
  buyInOnlineOffered?: boolean
  cancellationSummary?: RefundSummary | null
}

// GEN-2610-007 - the badge's label in the UI language (the Your Events
// list's labels); the stored status stays English.
type DetailText = Dictionary['organiserDashboard']['eventDetail']
const STATUS_STYLE: Record<string, { bg: string; color: string; label: keyof Dictionary['organiserDashboard']['yourEvents'] }> = {
  DRAFT: { ...STATUS_TONE.gold, label: 'statusDraft' },
  APPROVED: { ...STATUS_TONE.sage, label: 'statusPublished' },
  PENDING_APPROVAL: { ...STATUS_TONE.gold, label: 'statusPending' },
  CANCELLED: { ...STATUS_TONE.error, label: 'statusCancelled' },
  COMPLETED: { bg: 'var(--afa-tint-08)', color: 'var(--afa-text-primary)', label: 'statusCompleted' },
}

function applicationStatusLabel(status: string, chrome: Dictionary['dashboardChrome']): string {
  switch (status) {
    case 'PENDING': return chrome.applicationPending
    case 'APPROVED': return chrome.applicationApproved
    case 'REJECTED': return chrome.applicationRejected
    case 'WAITLISTED': return chrome.applicationWaitlisted
    default: return status.toLowerCase()
  }
}

function bookingStatusLabel(status: string, d: DetailText): string {
  switch (status) {
    case 'PENDING': return d.bookingPending
    case 'CONFIRMED': return d.bookingConfirmed
    case 'CANCELLED': return d.bookingCancelled
    case 'REFUNDED': return d.bookingRefunded
    default: return d.bookingOther.replace('{status}', status.toLowerCase())
  }
}

const APPLICATION_STYLE: Record<string, { bg: string; color: string }> = {
  PENDING: { ...STATUS_TONE.gold },
  APPROVED: { ...STATUS_TONE.sage },
  REJECTED: { ...STATUS_TONE.error },
  // Applied when the lineup was full at application time (Hitesh's own
  // admin note, 22 Jul) - a real FCFS queue instead of a hard rejection.
  // No auto-promotion on cancellation exists yet (separate gap), so an
  // Organiser promotes manually the same way as any pending applicant -
  // the Approve/Reject UI below is enabled for WAITLISTED too.
  WAITLISTED: { ...STATUS_TONE.gold },
  // BUG-2610-022 - still undecided, but the event has happened: nothing
  // left to decide, so a neutral pill and no Approve/Reject.
  CLOSED: { ...STATUS_TONE.muted },
  // B9-12 - the artist withdrew: neutral, never the green APPROVED.
  WITHDREW: { ...STATUS_TONE.muted },
  // 23 Dec B2-A4 - the event was cancelled: neutral, not red "Rejected".
  EVENT_CANCELLED: { ...STATUS_TONE.muted },
}

function describeDefaultCompensation(event: EventDetail, d: DetailText): string {
  const t = event.defaultCompensationType || 'FREE'
  if (t === 'FREE') return d.compFree
  const withAmount = (label: string, amount: number | null | undefined) =>
    amount ? d.compWithAmount.replace('{label}', label).replace('{amount}', formatINR(amount)) : label
  if (t === 'PAID') return withAmount(d.compPaid, event.defaultFeeAmount)
  return withAmount(d.compBuyIn, event.defaultBuyInAmount)
}

// BUG-2612-054 - "3 tickets, a confirmed venue booking and 1 artist".
function commitmentsList(b: Pick<UnpublishBlockers, 'tickets' | 'venueBookings' | 'venueConfirmed' | 'artists'>, d: DetailText, locale: string): string {
  const parts: string[] = []
  if (b.tickets > 0) parts.push(b.tickets === 1 ? d.commitTicketsOne : d.commitTicketsMany.replace('{count}', String(b.tickets)))
  if (b.venueBookings > 0) parts.push(b.venueConfirmed ? d.commitVenueConfirmed : d.commitVenuePending)
  if (b.artists > 0) parts.push(b.artists === 1 ? d.commitArtistsOne : d.commitArtistsMany.replace('{count}', String(b.artists)))
  try {
    return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts)
  } catch {
    return parts.join(', ')
  }
}

export default function OrganiserEventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { t: tr, locale } = useLocale()
  const d = tr.organiserDashboard.eventDetail
  const confirmAction = useConfirm()
  const promptAction = usePrompt()
  // BUG-2612-021 - a direct-pay venue booking waiting on money says so
  // ("Venue accepted — pay ₹7,500"), not "Booking pending". null = normal label.
  const directPayText = (vb: EventDetail['venueBooking']): string | null => {
    const key = directPayLineKey(vb)
    if (!key || !vb) return null
    return key === 'venueAcceptedPay' ? d.venueAcceptedPay.replace('{amount}', formatINR(vb.amount)) : d.paymentMarkedWaiting
  }
  const { id } = use(params)
  const { data: session, status } = useSession()
  const router = useRouter()
  const [event, setEvent] = useState<EventDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const { showToast } = useToast()
  const [toggling, setToggling] = useState(false)
  const [cancellingEvent, setCancellingEvent] = useState(false)
  const [actingOn, setActingOn] = useState<string | null>(null)
  // Batch 4 B - overlap requests on this show (asNew: B's applicants booked
  // elsewhere; asBooked: A's artists asking to play another show).
  const [overlaps, setOverlaps] = useState<{ asNew: OverlapItem[]; asBooked: OverlapItem[] }>({ asNew: [], asBooked: [] })
  const [walletBalance, setWalletBalance] = useState(0)
  const [applyingWallet, setApplyingWallet] = useState(false)

  useEffect(() => {
    if (status === 'unauthenticated') {
      guardSignIn(router)
    }
  }, [status, router])

  // Returns the event it loaded (null on failure) so callers can read it at once.
  const fetchEvent = async (): Promise<EventDetail | null> => {
    let fresh: EventDetail | null = null
    try {
      const res = await fetch(`/api/events/${id}/owner`)
      if (!res.ok) {
        if (res.status === 403) throw new Error(d.noAccess)
        throw new Error(d.notFound)
      }
      const data = await res.json()
      setEvent(data)
      fresh = data
      const ovRes = await fetch(`/api/events/${id}/overlaps`).catch(() => null)
      if (ovRes?.ok) setOverlaps(await ovRes.json())

      const statusRes = await fetch('/api/organisers/status')
      if (statusRes.ok) {
        const statusData = await statusRes.json()
        setWalletBalance(statusData.walletBalance || 0)
      }
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
    return fresh
  }

  const applyWalletCredit = async () => {
    if (!event?.venueBooking) return
    setApplyingWallet(true)
    try {
      const res = await fetch(`/api/venue-bookings/${event.venueBooking.id}/apply-wallet`, { method: 'PATCH' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || d.applyWalletFailed)
      await fetchEvent()
      showToast(d.walletCreditApplied.replace('{amount}', formatINR(data.applied)), 'success')
    } catch (err: any) {
      showToast(err.message || d.applyWalletFailed, 'error')
    } finally {
      setApplyingWallet(false)
    }
  }

  useEffect(() => {
    if (session?.user) {
      fetchEvent()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, id])

  const togglePublish = async () => {
    if (!event) return
    setToggling(true)
    const willPublish = event.status !== 'APPROVED'
    try {
      const res = await fetch(`/api/events/${event.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publish: willPublish }),
      })
      // BUG-2612-054 A - Unpublish with tickets / a venue booking / artists
      // attached is refused: say what is attached and offer the way out.
      if (!willPublish && res.status === 409) {
        const data = await res.json().catch(() => ({}))
        if (data.code === EVENT_HAS_COMMITMENTS && data.blockers) {
          setToggling(false)
          await explainUnpublishBlocked(data.blockers, !!data.cancelEventEnabled)
          return
        }
        throw new Error(data.error || d.publishFailed)
      }
      // BUG-2612-018 - a phone-gate 403 gets a "Verify now" action.
      if (!res.ok) throw errorWithVerifyAction(d.publishFailed, await res.json().catch(() => ({})), tr.addPhone.verifyNowAction, currentPathForVerify())
      const updated = await res.json()
      // PATCH /api/events/[id] intentionally returns a bare
      // prisma.event.update() result with no relations - venue,
      // applications, lineup, ticketTiers, panelists are all absent. This
      // page renders several of those unconditionally (event.venue.name,
      // event.lineup.some(...), event.applications.length) with no
      // optional chaining, so setEvent(updated) here used to crash the
      // page immediately after every single Publish/Unpublish click, for
      // every event with a venue attached - confirmed 100% reproducible,
      // unrelated to Competition Show or venue-approval status (found
      // during PR #300 click-testing, 31 Jul). Refetch the same rich
      // shape the page loaded with initially instead, matching the
      // pattern applyWalletCredit already uses above after its own
      // state-changing PATCH.
      const fresh = await fetchEvent()
      // The server re-checks the venue booking's confirmation status on
      // every call - clicking "publish" on an already-pending event isn't
      // a no-op, it's a legitimate recheck (useful if the venue owner
      // approved since the page last loaded). The toast used to always
      // say "Event published." regardless of what actually came back,
      // which was misleading when the real result was still pending.
      if (!willPublish) {
        showToast(d.eventUnpublished, 'success')
      } else if (updated.status === 'APPROVED') {
        showToast(d.eventPublished, 'success')
      } else if (updated.status === 'PENDING_APPROVAL') {
        // BUG-2612-021 - a direct-pay booking says where it really is.
        const line = directPayText(fresh?.venueBooking ?? null)
        showToast(line ?? d.submittedWaiting, 'success')
      } else {
        showToast(d.eventUpdated, 'success')
      }
    } catch (err: any) {
      showToast(err.message || d.publishFailed, 'error', err.toastAction)
    } finally {
      setToggling(false)
    }
  }

  const explainUnpublishBlocked = async (blockers: UnpublishBlockers, cancelEnabled: boolean) => {
    const body = d.unpublishBlockedBody.replace('{list}', commitmentsList(blockers, d, locale))
    if (!cancelEnabled) {
      await confirmAction({
        title: d.unpublishBlockedTitle,
        body: (
          <div data-afa-unpublish-blocked>
            <p style={{ margin: 0 }}>{body}</p>
            <p style={{ margin: 'var(--afa-space-3) 0 0' }}>
              {d.unpublishContactSupport.split('{email}')[0]}
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
              {d.unpublishContactSupport.split('{email}')[1] ?? ''}
            </p>
          </div>
        ),
        alertOnly: true,
      })
      return
    }
    const ok = await confirmAction({
      title: d.unpublishBlockedTitle,
      body: <p data-afa-unpublish-blocked style={{ margin: 0 }}>{body}</p>,
      confirmLabel: d.cancelEventInstead,
      cancelLabel: d.keepEvent,
      destructive: true,
    })
    if (ok) await cancelEvent()
  }

  // BUG-2612-054 B - Cancel event (FLAG_CANCEL_EVENT): name the event, say
  // what happens, require a 10-300 character reason, then one POST.
  const bookingsSeats = (bookings: number, seats: number) =>
    `${bookings === 1 ? d.commitBookingsOne : d.commitBookingsMany.replace('{count}', String(bookings))}, ${seats === 1 ? d.commitSeatsOne : d.commitSeatsMany.replace('{count}', String(seats))}`
  const cancelEvent = async () => {
    if (!event) return
    let preview: {
      counts?: { tickets: number; seats?: number; venueBookings: number; artists: number }; code?: string; alreadyCancelled?: boolean
      // R2 fix - present only with RAZORPAY_CONNECT on and something paid online.
      onlineRefunds?: { tickets: { count: number; paise: number }; venue: { count: number; paise: number }; artists?: { count: number; paise: number } }
      // Item 6 (one 7-day rule) - per venue / artist fee the organiser paid: back in full or not.
      organiserMoney?: { kind: 'venue' | 'artist'; id: string; name: string; amount: number; back: boolean }[]
      refundKey?: string
    } = {}
    try {
      const res = await fetch(`/api/events/${event.id}/cancel`)
      preview = await res.json()
      if (!res.ok) throw new Error((preview as any).error || d.cancelEventFailed)
    } catch (err: any) {
      showToast(err.message || d.cancelEventFailed, 'error')
      return
    }
    if (preview.alreadyCancelled) { await fetchEvent(); return }
    const c = preview.counts ?? { tickets: 0, venueBookings: 0, artists: 0 }
    // B9-11 - "1 booking, 3 seats", the same words as the venue-lost banner; each line only when it applies.
    const bookingsLine = bookingsSeats(c.tickets, c.seats ?? c.tickets)
    const artists = c.artists === 1 ? d.commitArtistsOne : d.commitArtistsMany.replace('{count}', String(c.artists))
    const bodyText = [
      c.tickets > 0 ? d.cancelEventBody.replace('{bookings}', bookingsLine) : '',
      c.venueBookings > 0 ? d.cancelEventBodyVenue : '',
      c.artists > 0 ? d.cancelEventBodyArtists.replace('{artists}', artists) : '',
      d.cancelEventUndone,
    ].filter(Boolean).join(' ')
    let reason = ''
    let tooShortOrLong = false
    for (;;) {
      const text = await promptAction({
        title: d.cancelEventTitle.replace('{title}', event.title),
        body: (
          <div data-afa-cancel-event-dialog>
            <p data-afa-cancel-event-body style={{ margin: 0 }}>{bodyText}</p>
            {preview.onlineRefunds && preview.onlineRefunds.tickets.count > 0 && (
              <p data-afa-cancel-online-refund style={{ margin: 'var(--afa-space-3) 0 0' }}>
                {d.cancelEventOnlineTicketsLine.replace('{bookings}', preview.onlineRefunds.tickets.count === 1 ? d.commitBookingsOne : d.commitBookingsMany.replace('{count}', String(preview.onlineRefunds.tickets.count))).replace('{amount}', formatINR(preview.onlineRefunds.tickets.paise / 100))}
              </p>
            )}
            {preview.onlineRefunds && preview.onlineRefunds.venue.count > 0 && (
              <p data-afa-cancel-online-venue-refund style={{ margin: 'var(--afa-space-3) 0 0' }}>
                {d.cancelEventOnlineVenueLine.replace('{amount}', formatINR(preview.onlineRefunds.venue.paise / 100))}
              </p>
            )}
            {/* 23 Dec B2-A5 - artist buy-ins paid online, refunded in full. */}
            {preview.onlineRefunds?.artists && preview.onlineRefunds.artists.count > 0 && (
              <p data-afa-cancel-online-artist-refund style={{ margin: 'var(--afa-space-3) 0 0' }}>
                {d.cancelEventOnlineArtistsLine.replace('{count}', String(preview.onlineRefunds.artists.count)).replace('{amount}', formatINR(preview.onlineRefunds.artists.paise / 100))}
              </p>
            )}
            {(preview.organiserMoney ?? []).map((m) => (
              <p key={m.id} data-afa-cancel-organiser-money={m.kind} data-afa-refund-back={m.back ? 'full' : 'none'} style={{ margin: 'var(--afa-space-3) 0 0' }}>
                {m.name}: {m.back ? tr.refundRule.popupFull.replace('{amount}', formatINR(m.amount)) : tr.refundRule.popupNone}
              </p>
            ))}
            {tooShortOrLong && <p role="alert" style={{ margin: 'var(--afa-space-3) 0 0', color: 'var(--afa-error-bright)' }}>{d.cancelEventReasonError}</p>}
          </div>
        ),
        inputLabel: d.cancelEventReasonLabel,
        defaultValue: reason,
        emptyError: d.cancelEventReasonError,
        confirmLabel: d.cancelEvent,
        cancelLabel: d.keepEvent,
        destructive: true,
      })
      if (text === null) return
      reason = text.trim()
      tooShortOrLong = reason.length < CANCEL_REASON_MIN || reason.length > CANCEL_REASON_MAX
      if (!tooShortOrLong) break
    }
    setCancellingEvent(true)
    try {
      const res = await fetch(`/api/events/${event.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, ...(preview.refundKey !== undefined ? { expectedRefundKey: preview.refundKey } : {}) }),
      })
      const data = await res.json().catch(() => ({}))
      // Item 6 - the refunds changed since the popup opened (midnight passed): nothing was cancelled.
      if (!res.ok) throw new Error(data.reason === REFUND_CHANGED_REASON ? tr.refundRule.refundChanged : data.error || d.cancelEventFailed)
      await fetchEvent()
      const pending = data.refundsPending as { count: number; paise: number } | undefined
      showToast(
        pending && pending.count > 0
          ? d.eventCancelledRefundsPendingToast.replace('{count}', String(pending.count)).replace('{amount}', formatINR(pending.paise / 100))
          : d.eventCancelledToast,
        'success',
      )
    } catch (err: any) {
      showToast(err.message || d.cancelEventFailed, 'error')
    } finally {
      setCancellingEvent(false)
    }
  }

  // BUG-2612-035 - approve / reject an artist asks first, naming the artist.
  const reviewApplication = async (applicationId: string, newStatus: 'APPROVED' | 'REJECTED', artistName: string) => {
    const approve = newStatus === 'APPROVED'
    const ok = await confirmAction(localisedConfirm(
      approve ? 'approve' : 'reject',
      approve ? tr.common.confirmApproveApplication : tr.common.confirmRejectApplication,
      { name: artistName },
      approve ? d.approve : d.reject,
    ))
    if (!ok) return
    setActingOn(applicationId)
    try {
      // Approval no longer carries a per-artist compensation override — the
      // terms an artist applied under (event's declared default) are final
      // once approved. The API falls back to the event's own declared
      // default whenever these fields are omitted (see
      // /api/applications/[id]/route.ts).
      const res = await fetch(`/api/applications/${applicationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        // Batch 4 B - same organiser for both shows: this one confirm is their yes.
        body: JSON.stringify({ status: newStatus, ...(newStatus === 'APPROVED' ? { confirmOverlap: true } : {}) }),
      })
      if (!res.ok) {
        const data = await res.json()
        // S1b-b2 - approving a PAID/BUY_IN slot while W4 is closed: friendly line.
        throw new Error(waveErrorMessage(data, tr.launchWaves, d.updateApplicationFailed))
      }
      await fetchEvent()
      showToast(newStatus === 'APPROVED' ? d.applicationApproved : d.applicationRejected, 'success')
    } catch (err: any) {
      showToast(err.message || d.updateApplicationFailed, 'error')
    } finally {
      setActingOn(null)
    }
  }

  // Organiser-only override: keeps a cancelled Buy-in artist's amount as
  // wallet credit instead of the default refund. Never the reverse, never
  // the artist's call - see the API route's own comment for the reasoning.
  const convertToWalletCredit = async (performanceId: string) => {
    setActingOn(performanceId)
    try {
      const res = await fetch(`/api/performances/${performanceId}/refund-status`, { method: 'PATCH' })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || d.updateFailed)
      }
      await fetchEvent()
      showToast(d.keptAsWalletCredit, 'success')
    } catch (err: any) {
      showToast(err.message || d.updateFailed, 'error')
    } finally {
      setActingOn(null)
    }
  }

  if (status === 'loading' || loading) return (<><SiteNav /><DashboardShell><BrandLoader label={tr.dashboardChrome.loading} /></DashboardShell></>)
  if (!session) return (<><SiteNav /><DashboardShell>{null}</DashboardShell></>)
  if (error && !event) return (<><SiteNav /><DashboardShell><div style={{ padding: 'var(--afa-space-32px)', color: 'var(--afa-error-bright)' }}>{error}</div></DashboardShell></>)
  if (!event) return (<><SiteNav /><DashboardShell><div style={{ padding: 'var(--afa-space-32px)' }}>{d.notFound}</div></DashboardShell></>)

  const statusStyle = STATUS_STYLE[event.status] || STATUS_STYLE.DRAFT
  // B6 item 5 - Edit / Share poster / Choose another venue per status.
  const view = organiserEventView(event.status)

  return (
    <>
      <SiteNav />
      <DashboardShell>
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '760px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6)' }}>
          <BackLink href="/dashboard/organiser" label={d.backToEvents} />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 'var(--afa-space-4)', marginBottom: 'var(--afa-space-28px)', gap: 'var(--afa-space-4)', flexWrap: 'wrap' }}>
            <div>
              <PageTitle size="lg" style={{ marginBottom: 'var(--afa-space-6px)' }}>
                {event.title}
              </PageTitle>
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.6 }}>
                {formatDate(event.date, 'medium', locale)} · {formatEventTimeRange(event.startTime, event.endTime).replace(' (next day)', ` (${d.nextDay})`)}
              </p>
            </div>
            <span
              style={{
                fontSize: 'var(--afa-text-small)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em',
                padding: 'var(--afa-space-6px) var(--afa-space-14px)', borderRadius: 'var(--afa-radius-pill)', background: statusStyle.bg, color: statusStyle.color, whiteSpace: 'nowrap',
              }}
            >
              {tr.organiserDashboard.yourEvents[statusStyle.label]}
              {/* GEN-2612-018 - say what a draft means for the audience. */}
              {event.status === 'DRAFT' && <span data-afa-draft-note style={{ textTransform: 'none', fontWeight: 600 }}> · {tr.venueTurn.draftNotVisible}</span>}
            </span>
          </div>

          {/* B4 (23 Dec) - the venue owner cancelled the confirmed booking. */}
          {event.venueLost && (
            <div
              role="alert"
              data-afa-venue-lost-banner
              style={{
                display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--afa-space-3)',
                background: STATUS_TONE.error.bg, color: STATUS_TONE.error.color, borderLeft: '4px solid currentColor',
                borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-14px) var(--afa-space-4)', marginBottom: 'var(--afa-space-5)',
              }}
            >
              <p style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: 600, overflowWrap: 'anywhere', minWidth: 0, flex: '1 1 220px' }}>
                {d.venueLostBanner.replace('{count}', bookingsSeats(event.bookingsSold ?? 0, event.ticketsSold ?? 0))}
              </p>
              <span style={{ display: 'inline-flex', gap: 'var(--afa-space-3)', flexWrap: 'wrap' }}>
                <Link href={`/dashboard/organiser/events/${event.id}/edit`} data-afa-venue-lost-choose style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 700, color: 'inherit', textDecoration: 'underline', whiteSpace: 'nowrap' }}>
                  {tr.venueTurn.chooseVenue}
                </Link>
                {event.cancelEventEnabled && (
                  <Button variant="text-link" type="button" data-afa-venue-lost-cancel onClick={() => void cancelEvent()} style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 700, color: 'inherit', whiteSpace: 'nowrap' }}>
                    {d.cancelEvent}
                  </Button>
                )}
              </span>
            </div>
          )}

          {/* GEN-2612-018 - venue booking status, coloured by whose turn it is. */}
          {event.venue && event.venueBooking && !event.venueLost && (
            <VenueTurnLine
              booking={event.venueBooking}
              viewer="ORGANISER"
              ownerName={event.venue.name}
              chooseVenueHref={view.showChooseAnotherVenue ? `/dashboard/organiser/events/${event.id}/edit` : undefined}
              timesChanged={timesChangedAfterAcceptance(event.venueBooking, event.venue, event.startTime, event.endTime)}
            />
          )}

          {/* BUG-2612-023 - a rejected special note used to show its reason
              only inside Edit Event; say it here, with a way to fix it. */}
          {event.specialNotesStatus === 'REJECTED' && (
            <div
              role="status"
              data-afa-note-rejected-banner
              style={{
                display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--afa-space-3)',
                background: STATUS_TONE.error.bg, color: STATUS_TONE.error.color,
                borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-14px) var(--afa-space-4)', marginBottom: 'var(--afa-space-5)',
              }}
            >
              <p style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: 600, overflowWrap: 'anywhere', minWidth: 0, flex: '1 1 220px' }}>
                {d.noteRejectedBanner.replace('{reason}', event.specialNotesRejectionReason || '—')}
              </p>
              <Link
                href={noteEditUrl(event.id)}
                data-afa-edit-note-link
                style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 700, color: 'inherit', textDecoration: 'underline', whiteSpace: 'nowrap' }}
              >
                {d.editNote}
              </Link>
            </div>
          )}

          {/* GEN-2612-015 - the approved counterpart of the banner above. */}
          {event.specialNotesStatus === 'APPROVED' && (
            <div
              role="status"
              data-afa-note-approved-banner
              style={{
                background: STATUS_TONE.sage.bg, color: STATUS_TONE.sage.color,
                borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-14px) var(--afa-space-4)', marginBottom: 'var(--afa-space-5)',
              }}
            >
              <p style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: 600, overflowWrap: 'anywhere' }}>
                {tr.organiserDashboard.editEvent.notesApproved}
              </p>
            </div>
          )}

          {/* B6 item 5 - a cancelled event says what happened to the money. */}
          {view.showRefundSummary && event.cancellationSummary && (
            <div data-afa-refund-summary role="status" style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)', marginBottom: 'var(--afa-space-5)' }}>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-2)' }}>
                {d.refundSummaryTitle}
              </h3>
              <p data-afa-refund-summary-tickets style={{ margin: 0, fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
                {d.refundSummaryTickets.replace('{count}', String(event.cancellationSummary.ticketsCancelled))}
              </p>
              {event.cancellationSummary.refunded.count > 0 && (
                <p data-afa-refund-summary-refunded style={{ margin: 'var(--afa-space-2) 0 0', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
                  {d.refundSummaryRefunded.replace('{count}', String(event.cancellationSummary.refunded.count)).replace('{amount}', formatINR(event.cancellationSummary.refunded.amount))}
                </p>
              )}
              {event.cancellationSummary.pending.count > 0 && (
                <p data-afa-refund-summary-pending style={{ margin: 'var(--afa-space-2) 0 0', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
                  {d.refundSummaryPending.replace('{count}', String(event.cancellationSummary.pending.count)).replace('{amount}', formatINR(event.cancellationSummary.pending.paise / 100))}
                </p>
              )}
            </div>
          )}

          {view.showSharePoster && (
          <div style={{ marginBottom: 'var(--afa-space-5)' }}>
            {event.venueBooking?.status === 'CONFIRMED' ? (
              <PosterShareCard
                src={`/api/posters/organiser/${event.id}`}
                filename={`${event.title}-poster.png`}
                title={event.title}
              />
            ) : (
              // Poster generation 404s until the venue booking is
              // CONFIRMED (see /api/posters/organiser/[eventId] - by
              // design, Session 39: date/venue/lineup can still change
              // while pending). Before this fix the card rendered
              // anyway, showing a broken image and a Share button that
              // would always fail. Found via live device test 29 Jul.
              <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
                <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-2)' }}>
                  {d.sharePosterTitle}
                </h3>
                <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6 }}>
                  {/* B9-15 - venue lost: the poster comes back with the new venue. */}
                  {event.venueLost ? d.posterAfterNewVenue : event.venue ? d.posterAfterConfirm : d.posterAfterBooking}
                </p>
              </div>
            )}
          </div>
          )}

          {/* Overview */}
          <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
            <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.8, marginBottom: 'var(--afa-space-5)', lineHeight: 1.6 }}>{event.description}</p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--afa-space-5)' }}>
              <div>
                <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{d.seats}</p>
                <p style={{ fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>{d.seatsAvailable.replace('{available}', String(event.availableSeats)).replace('{total}', String(event.totalSeats))}</p>
              </div>
              <div>
                <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{d.ticketPrice}</p>
                <p style={{ fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>
                  {event.isFree
                    ? d.free
                    : event.ticketPrice
                    ? formatINR(event.ticketPrice)
                    : event.ticketTiers && event.ticketTiers.length > 0
                    ? (() => {
                        const prices = event.ticketTiers.map((t) => t.price)
                        const min = Math.min(...prices)
                        const max = Math.max(...prices)
                        return min === max ? formatINR(min) : `${formatINR(min)} – ${formatINR(max)}`
                      })()
                    : '—'}
                </p>
              </div>
              {event.dresscode && (
                <div>
                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{d.dressCode}</p>
                  <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>{event.dresscode}</p>
                </div>
              )}
              {event.vibe && (
                <div>
                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{d.vibe}</p>
                  <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>{event.vibe}</p>
                </div>
              )}
            </div>
          </div>

          {/* Venue booking */}
          <div
            data-afa-venue-card
            data-afa-venue-card-tone={venueTurnState(event.venueBooking, 'ORGANISER')?.tone ?? 'none'}
            style={{
              background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)',
              // GEN-2612-018 - the card's edge carries the turn colour.
              ...(event.venue && event.venueBooking ? { borderLeft: `4px solid ${STATUS_TONE[TURN_TONE_TO_STATUS[venueTurnState(event.venueBooking, 'ORGANISER')!.tone]].color}` } : {}),
            }}
          >
            <h2 style={{ fontSize: 'var(--afa-text-body)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>{d.venue}</h2>
            {event.venue ? (
              <div>
                <p style={{ fontSize: 'var(--afa-text-body-lg)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>{event.venue.name}</p>
                <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-10px)' }}>{formatVenueAddress(event.venue)}</p>
                {event.venueBooking && (
                  <>
                    <span
                      data-afa-venue-booking-line={directPayLineKey(event.venueBooking) ?? event.venueBooking.status}
                      style={{
                        fontSize: 'var(--afa-text-micro)', fontWeight: 700, textTransform: directPayLineKey(event.venueBooking) ? 'none' : 'uppercase', letterSpacing: '0.05em',
                        padding: '5px var(--afa-space-10px)', borderRadius: 'var(--afa-radius-pill)', // token-ok(spacing-literal): 5px odd value, no exact token (GEN-2609-107)
                        // GEN-2612-018 - the pill takes the turn colour too.
                        background: STATUS_TONE[TURN_TONE_TO_STATUS[venueTurnState(event.venueBooking, 'ORGANISER')!.tone]].bg,
                        color: STATUS_TONE[TURN_TONE_TO_STATUS[venueTurnState(event.venueBooking, 'ORGANISER')!.tone]].color,
                      }}
                    >
                      {directPayText(event.venueBooking) ?? bookingStatusLabel(event.venueBooking.status, d)}
                    </span>
                    {(() => {
                      // B9-14 (23 Dec) - a cancelled, paid booking says where the money is.
                      const r = venueRefundState(event.venueBooking as VenueRefundRow)
                      if (!r) return null
                      const amount = formatINR(r.amount)
                      const text = r.kind === 'refunded' && r.at
                        ? d.venueRefundedOn.replace('{amount}', amount).replace('{date}', formatDate(r.at, 'short', locale))
                        : r.kind === 'refunded' ? d.venueRefunded.replace('{amount}', amount) : d.venueRefundInProgress.replace('{amount}', amount)
                      return <p data-afa-venue-refund-line={r.kind} style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)', margin: 'var(--afa-space-2) 0 0' }}>{text}</p>
                    })()}
                    {/* BUG-2612-047 - the same hours + rate + total the owner sees, next to the event times. */}
                    <p data-afa-venue-hire-line style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', margin: 'var(--afa-space-2) 0 0' }}>
                      {formatEventTimeRange(event.startTime, event.endTime).replace(' (next day)', ` (${d.nextDay})`)} · {rateMaths({
                        date: '',
                        startTime: event.startTime,
                        endTime: event.endTime,
                        rateType: event.venueBooking.agreedRateType ?? event.venue.rateType,
                        hourlyRate: event.venue.hourlyRate,
                        dailyRate: event.venue.dailyRate,
                        minDurationHours: event.venue.minDurationHours,
                        amount: event.venueBooking.amount,
                        durationHours: event.venueBooking.durationHours,
                        snapshotHourlyRate: event.venueBooking.snapshotHourlyRate,
                      }, { hr: tr.venueDashboard.bookings.unitHr, day: tr.venueDashboard.bookings.unitDay, days: tr.venueDashboard.bookings.unitDays })}
                    </p>
                    {directPayLineKey(event.venueBooking) === 'venueAcceptedPay' && (
                      // BUG-2612-021 - straight to the payment card on the Requests page.
                      <Link
                        href={payNowHref(event.venueBooking.id)}
                        data-afa-pay-now
                        style={{
                          display: 'inline-block', marginLeft: 'var(--afa-space-2)', fontSize: 'var(--afa-text-ui)', fontWeight: 700,
                          color: 'var(--afa-text-primary)', textDecoration: 'underline',
                        }}
                      >
                        {d.payNow}
                      </Link>
                    )}
                    {!!event.venueBooking.platformFeeAmount && event.venueBooking.platformFeeAmount > 0 && (
                      <div style={{ marginTop: 'var(--afa-space-3)', paddingTop: 'var(--afa-space-3)', borderTop: '1px solid var(--afa-tint-06)' }}>
                        <p data-afa-platform-fee style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.7, marginBottom: walletBalance > 0 ? 'var(--afa-space-2)' : 0 }}>
                          {d.platformFeeRemaining.replace('{amount}', formatINR(event.venueBooking.platformFeeAmount))}
                        </p>
                        {walletBalance > 0 && (
                          <Button
                            data-afa-apply-wallet
                            variant="outline-accent"
                            size="sm"
                            fullWidth={false}
                            onClick={applyWalletCredit}
                            disabled={applyingWallet}
                          >
                            {applyingWallet ? d.applying : <><Icon name="wallet" size={14} style={INLINE_ICON_STYLE} /> {d.applyWalletCredit.replace('{amount}', formatINR(walletBalance))}</>}
                          </Button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
                {d.noVenueYet} {view.showChooseAnotherVenue && <Link href={`/dashboard/organiser/events/${event.id}/edit`} style={{ color: 'var(--afa-fill-solid)', fontWeight: 600 }}>{d.addVenueLink}</Link>}
              </p>
            )}
          </div>

          {event.lineup.some((p) => p.cancelledAt) && (
            <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
              <h2 style={{ fontSize: 'var(--afa-text-body)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>
                {d.cancelledPerformances}
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
                {event.lineup.filter((p) => p.cancelledAt).map((p) => (
                  <div key={p.id} style={{ padding: 'var(--afa-space-14px) var(--afa-space-4)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-md)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--afa-space-6px)', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
                      <span style={{ fontWeight: 600, fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>
                        {publicName({ stageName: p.artist.stageName, ...p.artist.user })}
                      </span>
                      <span style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
                        {d.cancelledOn.replace('{date}', formatDate(p.cancelledAt as string, 'medium', locale))}
                      </span>
                    </div>
                    {/* 30 Nov follow-up: null status = direct pay, no refund happened - no line. */}
                    {p.compensationType === 'BUY_IN' && p.buyInAmount && buyInCancelledLineKey(p.buyInRefundStatus) && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
                        <span data-afa-refund-status={p.buyInRefundStatus ?? ''} style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.7 }}>
                          {d[buyInCancelledLineKey(p.buyInRefundStatus)!].replace('{amount}', formatINR(p.buyInAmount))}
                        </span>
                        {p.buyInRefundStatus === 'REFUNDED' && (
                          <Button
                            data-afa-keep-wallet-credit
                            variant="outline-neutral"
                            size="sm"
                            fullWidth={false}
                            onClick={() => convertToWalletCredit(p.id)}
                            disabled={actingOn === p.id}
                          >
                            {actingOn === p.id ? d.updating : d.keepAsWalletCredit}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Applications */}
          <OverlapRequestsPanel items={overlaps.asBooked} a={tr.artistDashboard} locale={locale} onAnswered={() => { fetchEvent() }} onError={(m) => showToast(m, 'error')} />
          <div id="applications" style={{ scrollMarginTop: 'var(--afa-space-64px)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
            <h2 style={{ fontSize: 'var(--afa-text-body)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-1)' }}>
              {d.artistApplications} {event.applications.length > 0 && `(${event.applications.length})`}
            </h2>
            {event.applications.length > 0 && (
              <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.55, marginBottom: 'var(--afa-space-14px)' }}>
                {d.termsIntro.split('{terms}')[0]}<strong data-afa-default-compensation>{describeDefaultCompensation(event, d)}</strong>{d.termsIntro.split('{terms}')[1]}
                {event.defaultCompensationType === 'BUY_IN' && ` ${event.buyInOnlineOffered ? d.buyInOnlineNote : d.buyInDirectNote}`}
              </p>
            )}
            {event.applications.length === 0 ? (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>{d.noApplications}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
                {event.applications.map((app) => {
                  // B9-12 - a withdrawal shows only "Withdrew" (also once the event is cancelled).
                  const shownStatus = organiserApplicationStatus(app.status, event, event.lineup.filter((p) => p.artistId === app.artist.id))
                  const appStyle = APPLICATION_STYLE[shownStatus] || APPLICATION_STYLE.PENDING
                  // Batch 4 B - booked elsewhere at the same time: amber row with
                  // the shared timeline and why Approve waits (text, not colour alone).
                  const ov = overlaps.asNew.filter((o) => o.artistId === app.artist.id)
                  const ovOpen = app.status === 'PENDING' || app.status === 'WAITLISTED'
                  // B2 - one rule for the line (never "other organiser" when both shows
                  // are theirs) and for whether it blocks Approve; NEEDS_TIMES blocks.
                  const ovText = (o: OverlapItem): string | null => {
                    const k = overlapReasonKey(o)
                    return k ? tr.artistDashboard[k] : null
                  }
                  const ovBlock = ovOpen ? ov.filter(isOverlapBlocking).map(ovText).find((r) => r) ?? null : null
                  return (
                    <div key={app.id} data-afa-application={app.id} data-afa-overlap-row={ov.length > 0 ? (ovBlock ? 'blocked' : 'clear') : undefined} style={{ padding: 'var(--afa-space-14px) var(--afa-space-4)', background: ov.length > 0 ? 'var(--afa-amber-wash)' : 'var(--afa-surface-raised)', border: ov.length > 0 ? '1px solid var(--afa-amber-border)' : undefined, borderRadius: 'var(--afa-radius-md)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--afa-space-3)', marginBottom: 'var(--afa-space-6px)' }}>
                        {/* B5 - photo, name, art form, rating if any, and a visible profile link. */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-3)', minWidth: 0 }}>
                          <ArtistAvatar src={app.artist.user.avatar ?? null} name={publicName({ stageName: app.artist.stageName, ...app.artist.user })} />
                          <div style={{ minWidth: 0 }}>
                            <span style={{ display: 'block', fontWeight: 600, fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', overflowWrap: 'anywhere' }}>
                              {publicName({ stageName: app.artist.stageName, ...app.artist.user })}
                            </span>
                            <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--afa-space-2)', fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)' }}>
                              {artFormLine(app.artist.genre, locale, tr.eventTypes) && <span data-afa-application-art-form>{artFormLine(app.artist.genre, locale, tr.eventTypes)}</span>}
                              {app.artistRating && (
                                <span data-afa-application-rating>
                                  <RatingStars rating={app.artistRating.average} label={tr.artistDashboard.ratingOutOf5.replace('{rating}', String(app.artistRating.average))} /> {app.artistRating.average}
                                </span>
                              )}
                              <Link href={`/artists/${app.artist.id}`} data-afa-application-profile style={{ color: 'var(--afa-text-primary)', fontWeight: 600, textDecoration: 'underline' }}>
                                {tr.artistsPage.viewProfile}
                              </Link>
                            </span>
                          </div>
                        </div>
                        <span data-afa-status={shownStatus} style={{ flexShrink: 0, whiteSpace: 'nowrap', fontSize: 'var(--afa-text-micro)', fontWeight: 700, textTransform: 'uppercase', padding: 'var(--afa-space-1) var(--afa-space-10px)', borderRadius: 'var(--afa-radius-pill)', background: appStyle.bg, color: appStyle.color }}>
                          {shownStatus === 'WITHDREW' ? d.appWithdrew : shownStatus === 'EVENT_CANCELLED' ? tr.common.applicationEventCancelled : shownStatus === 'CLOSED' ? tr.common.applicationClosed : applicationStatusLabel(app.status, tr.dashboardChrome)}
                        </span>
                      </div>
                      {(() => {
                        // 23 Dec B2-C4 - approved: waiting for the buy-in / paid / the artist withdrew.
                        const artistRows = event.lineup.filter((p) => p.artistId === app.artist.id)
                        const g = gigState(app.status, artistRows)
                        // B8 - applying again after paying online for this show: it counts if approved.
                        const credit = app.status === 'PENDING' || app.status === 'WAITLISTED' ? carryCredit(artistRows as unknown as CarryRow[]) : null
                        if (credit) {
                          return (
                            <p data-afa-app-already-paid style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-6px)' }}>
                              {d.appAlreadyPaid.replace('{amount}', formatINR(credit.creditPaise / 100)).replace('{date}', carryDayLabel(credit.paidAt))}
                            </p>
                          )
                        }
                        const line = g.kind === 'approvedUnpaid'
                          ? (g.dueBy ? d.appWaitingForDue.replace('{date}', formatDate(g.dueBy, 'dateTime', locale)) : d.appWaitingFor).replace('{amount}', formatINR(g.amount))
                          : g.kind === 'confirmed' && g.paidAmount
                            ? d.appConfirmedPaid.replace('{amount}', formatINR(g.paidAmount))
                            : null // B9-12 - "Withdrew" is the pill now, not a second line
                        return line ? <p data-afa-app-pay-state={g.kind} style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-6px)' }}>{line}</p> : null
                      })()}
                      {ov.map((o, i) => (
                        <div key={i} data-afa-overlap-applicant={o.status} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-1)', marginBottom: 'var(--afa-space-10px)' }}>
                          {o.timeline ? (
                            <OverlapTimeline timeline={o.timeline} a={tr.artistDashboard} />
                          ) : o.otherShow ? (
                            <p data-afa-overlap-other-show style={{ margin: 0, fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
                              {tr.artistDashboard.overlapOtherShowTime.replace('{start}', formatAmPm(o.otherShow.start)).replace('{end}', formatAmPm(o.otherShow.end)).replace('{area}', o.otherShow.area ? `, ${o.otherShow.area}` : '')}
                            </p>
                          ) : null}
                          {ovOpen && ovText(o) && (
                            <p data-afa-overlap-reason style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                              {ovText(o)}
                            </p>
                          )}
                        </div>
                      ))}
                      {app.message && <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.7, marginBottom: 'var(--afa-space-10px)' }}>{app.message}</p>}
                      {shownStatus !== 'CLOSED' && (app.status === 'PENDING' || app.status === 'WAITLISTED') && (
                        <div style={{ display: 'flex', gap: 'var(--afa-space-2)' }}>
                          <Button
                            data-afa-review="approve"
                            variant="success"
                            size="sm"
                            fullWidth={false}
                            onClick={() => reviewApplication(app.id, 'APPROVED', publicName({ stageName: app.artist.stageName, ...app.artist.user }))}
                            disabled={actingOn === app.id || !!ovBlock}
                            title={ovBlock ?? undefined}
                          >
                            {d.approve}
                          </Button>
                          <Button
                            data-afa-review="reject"
                            variant="outline-error"
                            size="sm"
                            fullWidth={false}
                            onClick={() => reviewApplication(app.id, 'REJECTED', publicName({ stageName: app.artist.stageName, ...app.artist.user }))}
                            disabled={actingOn === app.id}
                          >
                            {d.reject}
                          </Button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div data-afa-action-row style={{ display: 'flex', gap: 'var(--afa-space-3)', flexWrap: 'wrap' }}>
            {/* B9-13 (23 Dec) - a cancelled event has nothing to edit, line up or check in: Sales only. */}
            {view.showEdit && (
            <Link
              data-afa-edit-event
              href={`/dashboard/organiser/events/${event.id}/edit`}
              style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-on-fill-solid)', background: 'var(--afa-fill-solid)', textDecoration: 'none', padding: 'var(--afa-space-3) var(--afa-space-6)', borderRadius: 'var(--afa-radius-md)' }}
            >
              {d.editEvent}
            </Link>
            )}
            {event.status !== 'CANCELLED' && (
            <Link
              href={`/dashboard/organiser/events/${event.id}/lineup`}
              style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)', background: 'transparent', border: '1px solid var(--afa-tint-20)', textDecoration: 'none', padding: 'var(--afa-space-3) var(--afa-space-6)', borderRadius: 'var(--afa-radius-md)' }}
            >
              <Icon name="music" size={16} style={INLINE_ICON_STYLE} /> {d.lineup}
            </Link>
            )}
            {/* QA walkthrough 30 Nov 2026 - nothing to check in or sell until the
                event is live: hidden while Draft or waiting on the venue owner. */}
            {event.status !== 'DRAFT' && event.status !== 'PENDING_APPROVAL' && (
              <>
                {event.status !== 'CANCELLED' && <Link
                  data-afa-checkin-link
                  href={`/dashboard/organiser/events/${event.id}/checkin`}
                  style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)', background: 'transparent', border: '1px solid var(--afa-tint-20)', textDecoration: 'none', padding: 'var(--afa-space-3) var(--afa-space-6)', borderRadius: 'var(--afa-radius-md)' }}
                >
                  <Icon name="ticket" size={16} style={INLINE_ICON_STYLE} /> {d.checkIn}
                </Link>}
                <Link
                  href={`/dashboard/organiser/events/${event.id}/sales`}
                  style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)', background: 'transparent', border: '1px solid var(--afa-tint-20)', textDecoration: 'none', padding: 'var(--afa-space-3) var(--afa-space-6)', borderRadius: 'var(--afa-radius-md)' }}
                >
                  <Icon name="trendUp" size={16} style={INLINE_ICON_STYLE} /> {d.sales}
                </Link>
              </>
            )}
            {/* BUG-2612-054 - a cancelled event can't be published again. */}
            {event.status !== 'CANCELLED' && (
            <Button
              variant="primary"
              size="lg"
              fullWidth={false}
              onClick={togglePublish}
              disabled={toggling}
              title={
                event.status === 'PENDING_APPROVAL'
                  ? d.waitingOnVenueHint
                  : undefined
              }
              // BUG-2610-023 sweep - same `background: undefined` override as
              // the artist Apply button: only Unpublish sets its own outline.
              style={{
                ...(event.status === 'APPROVED' ? { color: 'var(--afa-text-primary)', background: 'transparent', border: '1px solid var(--afa-tint-20)' } : {}),
                opacity: toggling ? 0.6 : 1,
              }}
            >
              {toggling
                ? d.updating
                : event.status === 'APPROVED'
                ? d.unpublish
                : event.status === 'PENDING_APPROVAL'
                ? d.checkApproval
                : venuePendingForPublish(event.venueBooking)
                ? tr.venueTurn.publishPendingVenue
                : d.publishEvent}
            </Button>
            )}
            {event.cancelEventEnabled && event.status !== 'CANCELLED' && event.status !== 'COMPLETED' && (
              <Button
                variant="primary"
                size="lg"
                fullWidth={false}
                data-afa-cancel-event
                onClick={cancelEvent}
                disabled={cancellingEvent}
                style={{ color: 'var(--afa-error-bright)', background: 'transparent', border: '1px solid var(--afa-error-bright)', opacity: cancellingEvent ? 0.6 : 1 }}
              >
                {cancellingEvent ? d.updating : d.cancelEvent}
              </Button>
            )}
          </div>
        </div>
      </main>
      </DashboardShell>
    </>
  )
}
