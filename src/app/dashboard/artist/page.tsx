'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { Fragment, useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import SiteNav from '@/components/SiteNav'
import BrandLoader from '@/components/BrandLoader'
import DashboardShell from '@/components/DashboardShell'
import { fillSolidTint, FILL_SOLID_TINT, STATUS_TONE } from '@/lib/statusStyle'
import Button from '@/components/ui/Button'
import RatingStars from '@/components/ui/RatingStars'
import { displayApplicationStatus, splitApplicationsByEventDate } from '@/lib/application-status'
import { formatClock, formatDate } from '@/lib/format-date'
import { countText } from '@/lib/i18n/plural'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { useConfirm } from '@/components/ConfirmDialog'
import { localisedConfirm } from '@/lib/confirm-action-copy'
import { performanceCancelOutcomeBody, performancePopupOutcome } from '@/components/dashboard/performance-cancel-outcome'
import { REFUND_CHANGED_REASON } from '@/lib/refund-rule'
import { performanceDirection } from '@/lib/performance-direct-pay'
import { PageTitle } from '@/components/dashboard/PageTitle'
import PerformanceDirectPay from '@/components/dashboard/PerformanceDirectPay'
import { formatINR } from '@/lib/money-display'
import { Icon, INLINE_ICON_STYLE } from '@/components/Icon'
import { eventStartInstant } from '@/lib/refund-policy'
import { buyInSpendRupees } from '@/lib/buyin-carry'
import { guardSignIn } from '@/lib/sign-in-guard'
import LineupChangeBox from '@/components/dashboard/LineupChangeBox'
import type { LineupChangeCard } from '@/lib/lineup-change-card'

interface Application {
  id: string
  message: string
  status: string
  createdAt: string
  event: {
    id: string
    title: string
    date: string
    startTime?: string
    status?: string
    venue: { name: string; city: string } | null
    organiser: { orgName: string }
  }
}

interface Review {
  id: string
  rating: number
  comment: string | null
  createdAt: string
  user: { name: string; displayName: string | null }
  reply: { text: string; author: { name: string; displayName: string | null } } | null
}

interface TourInvite {
  id: string
  tour: {
    id: string
    title: string
    subject: string | null
    slug: string
    organiser: { orgName: string }
    stops: { id: string; title: string; date: string; venue: { name: string; city: string } | null }[]
  }
}

interface Performance {
  id: string
  slot: number
  duration: number
  compensationType: 'PAID' | 'FREE' | 'BUY_IN'
  feeAmount: number | null
  buyInAmount: number | null
  cancelledAt: string | null
  directPayStatus?: string | null
  confirmedAt?: string | null
  onlinePaymentId?: string | null
  // Batch 4 C2 item 1 - the Stay / Leave offer after the organiser changed the show (server-built).
  changeOffer?: LineupChangeCard
  event: {
    id: string
    title: string
    date: string
    startTime: string
    status?: string
    venue: { name: string; city: string } | null
    organiser?: { orgName: string } | null
  }
  reviews: Review[]
}

interface Follower {
  id: string
  createdAt: string
  user: { name: string; displayName: string | null; avatar: string | null }
}

interface ArtistProfile {
  id: string
  bio: string
  genre: string[]
  styleTag: string[]
  socialLinks: Record<string, string> | null
  name: string
  displayName: string | null
  email: string
  applications: Application[]
  performances: Performance[]
  followers: Follower[]
}

const APPLICATION_STYLE: Record<string, { bg: string; color: string }> = {
  PENDING: { ...STATUS_TONE.gold },
  APPROVED: { ...STATUS_TONE.sage },
  REJECTED: { ...STATUS_TONE.error },
  WAITLISTED: { ...STATUS_TONE.gold },
  // BUG-2610-022 - undecided, but the event has happened: neutral, not gold.
  CLOSED: { ...STATUS_TONE.muted },
  // 23 Dec B2-A4 - the organiser cancelled the event: neutral, not red.
  EVENT_CANCELLED: { ...STATUS_TONE.muted },
}

// GEN-2610-007 - the pill's label in the UI language; the stored status
// stays English. An unknown status falls back to the old lower-case value.
function applicationStatusLabel(status: string, chrome: Dictionary['dashboardChrome']): string {
  switch (status) {
    case 'PENDING': return chrome.applicationPending
    case 'APPROVED': return chrome.applicationApproved
    case 'REJECTED': return chrome.applicationRejected
    case 'WAITLISTED': return chrome.applicationWaitlisted
    default: return status.toLowerCase()
  }
}

export default function ArtistDashboard() {
  const { t: tr, locale } = useLocale()
  const a = tr.artistDashboard
  const chrome = tr.dashboardChrome
  const { data: session, status } = useSession()
  const router = useRouter()
  const [, startTransition] = useTransition()
  const [navigatingEventId, setNavigatingEventId] = useState<string | null>(null)

  // Same click-guard pattern as /events, /artists, /venues (standing
  // rule, 1 Aug: every tile must open in a single click). These
  // Application cards were static with no navigation at all - found via
  // s60-my-applications-card-not-clickable while click-testing the
  // reputation epic.
  const goToEvent = (id: string) => {
    if (navigatingEventId) return
    setNavigatingEventId(id)
    startTransition(() => {
      router.push(`/events/${id}`)
    })
  }

  const [profile, setProfile] = useState<ArtistProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const confirm = useConfirm()
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState<string | null>(null)
  // 23 Dec B2-B - keeps the payment card and Upcoming Performances in step after a cancel.
  const [paymentsKey, setPaymentsKey] = useState(0)
  const reloadProfile = async () => {
    const refreshed = await fetch('/api/artists/me').catch(() => null)
    if (refreshed?.ok) setProfile(await refreshed.json())
  }
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [replySubmitting, setReplySubmitting] = useState<string | null>(null)
  const [localReplies, setLocalReplies] = useState<Record<string, { text: string; author: { name: string; displayName: string | null } }>>({})
  // Tour by Organiser (12 Aug) - pending Tour consent invites, same
  // "You've been tagged" inbox pattern as panelist/celebrity Accept-to-
  // Appear (GET /api/invites/mine).
  const [tourInvites, setTourInvites] = useState<TourInvite[]>([])
  const [respondingTour, setRespondingTour] = useState<string | null>(null)

  const submitReply = async (reviewId: string) => {
    const text = (replyDrafts[reviewId] || '').trim()
    if (!text) return
    setReplySubmitting(reviewId)
    try {
      const res = await fetch(`/api/reviews/${reviewId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || a.replyFailed)
      setLocalReplies((prev) => ({
        ...prev,
        [reviewId]: { text: data.text, author: { name: profile?.name || '', displayName: null } },
      }))
      setReplyDrafts((prev) => ({ ...prev, [reviewId]: '' }))
    } catch (err: any) {
      setError(err.message)
    } finally {
      setReplySubmitting(null)
    }
  }

  useEffect(() => {
    if (status === 'unauthenticated') {
      guardSignIn(router)
    }
  }, [status, router])

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const res = await fetch('/api/artists/me')
        if (!res.ok) throw new Error(a.profileLoadFailed)
        const data = await res.json()
        setProfile(data)
      } catch (err: any) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    if (session?.user) {
      fetchProfile()
    }
  }, [session])

  useEffect(() => {
    const fetchTourInvites = async () => {
      try {
        const res = await fetch('/api/invites/mine')
        if (res.ok) {
          const data = await res.json()
          setTourInvites(data.tourInvites || [])
        }
      } catch {
        // Non-critical for this view.
      }
    }
    if (session?.user) fetchTourInvites()
  }, [session])

  const respondToTourInvite = async (consentId: string, accept: boolean) => {
    // BUG-2612-035 - accept / decline a tour invite asks first, naming the organiser and the tour.
    const inv = tourInvites.find((i) => i.id === consentId)
    if (inv && !(await confirm(localisedConfirm(
      accept ? 'accept' : 'decline',
      accept ? tr.common.confirmAcceptInvite : tr.common.confirmDeclineInvite,
      { name: inv.tour.organiser.orgName, target: inv.tour.title },
      accept ? a.accept : a.decline,
    )))) return
    setRespondingTour(consentId)
    try {
      const res = await fetch(`/api/tour-invites/${consentId}/respond`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accept }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || a.respondFailed)
      setTourInvites((prev) => prev.filter((inv) => inv.id !== consentId))
    } catch (err: any) {
      setError(err.message)
    } finally {
      setRespondingTour(null)
    }
  }

  const cancelPerformance = async (p: Performance) => {
    const performanceId = p.id
    // 12 Nov - a CONFIRMED direct-pay slot: AFA records no buy-in refund, so
    // the dialog states the direct refund outcome instead (same as the panel).
    const dir = p.directPayStatus === 'CONFIRMED' ? performanceDirection(p) : null
    const me = profile?.displayName || profile?.name || ''
    const org = p.event.organiser?.orgName || ''
    // 23 Dec B2-B / one 7-day rule - same popup + rule as the payment card's Cancel slot.
    const rule = {
      eventDate: p.event.date,
      confirmedAt: p.confirmedAt,
      onlineBuyIn: !!p.onlinePaymentId && p.compensationType === 'BUY_IN',
      onlineFee: !!p.onlinePaymentId && p.compensationType === 'PAID',
      actor: 'ARTIST' as const,
      kind: (p.compensationType === 'PAID' ? 'PAID' : 'BUY_IN') as 'BUY_IN' | 'PAID',
    }
    const body = dir
      ? performanceCancelOutcomeBody({
          ...rule,
          amount: dir.amount,
          payeeName: dir.payee === 'ARTIST' ? me : org,
          payerName: dir.payer === 'ARTIST' ? me : org,
          v: tr.venueDirectPay,
          s: tr.performanceDirectPay,
          r: tr.refundRule,
          locale,
        })
      : a.cancelConfirmBody
    const title = dir ? tr.performanceDirectPay.cancelConfirmedTitle : a.cancelConfirmTitle
    if (!(await confirm({ title, body, confirmLabel: a.cancelConfirmLabel, cancelLabel: a.keepIt, destructive: true }))) return
    setCancelling(performanceId)
    try {
      // Item 6 - send what the popup showed; 409 REFUND_CHANGED cancels nothing.
      const res = await fetch(`/api/performances/${performanceId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dir ? { expectedOutcome: performancePopupOutcome(rule) } : {}),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.reason === REFUND_CHANGED_REASON ? tr.refundRule.refundChanged : data.error || a.cancelFailed)
      const refreshed = await fetch('/api/artists/me')
      if (refreshed.ok) setProfile(await refreshed.json())
      // 23 Dec B2-B - the payment card reloads too (no manual reload).
      setPaymentsKey((n) => n + 1)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setCancelling(null)
    }
  }

  // Batch 4 C2 item 1 - after Stay or Leave: the box goes, the card shows the new state.
  const refreshAfterChange = async () => {
    const refreshed = await fetch('/api/artists/me').catch(() => null)
    if (refreshed?.ok) setProfile(await refreshed.json())
    setPaymentsKey((n) => n + 1)
  }

  // Client-side mirror of the server's 24h gate - purely so the button
  // can be disabled/labeled correctly before a click; the real
  // enforcement is server-side in POST /api/performances/[id]/cancel.
  const canCancel = (p: Performance) => {
    // FIX-1 (24 Dec 2026): the same India-time start as the server.
    return eventStartInstant(p.event.date, p.event.startTime).getTime() - Date.now() >= 24 * 60 * 60 * 1000
  }

  if (status === 'loading' || loading) return (<><SiteNav /><BrandLoader label={chrome.loading} /></>)
  if (!session) return <SiteNav />
  if (error) return (<><SiteNav /><DashboardShell><div style={{ padding: 'var(--afa-space-32px)', color: 'var(--afa-error-bright)' }}>{error}</div></DashboardShell></>)
  if (!profile) return (<><SiteNav /><DashboardShell><div style={{ padding: 'var(--afa-space-32px)' }}>{chrome.profileNotFound}</div></DashboardShell></>)

  const upcoming = profile.performances
    // 23 Dec B2-A3 - a cancelled event's slot is never "upcoming" (also older
    // rows whose performance was not updated when the event was cancelled).
    .filter((p) => !p.cancelledAt && p.event.status !== 'CANCELLED' && new Date(p.event.date) >= new Date(new Date().toDateString()))
    .sort((a, b) => new Date(a.event.date).getTime() - new Date(b.event.date).getTime())

  // Profile completion - from live feedback (18 Jul): "notify user profile
  // completion percentage... recommend for early completion for better
  // result." Four equally-weighted checks, matching exactly what the
  // feedback named. A more complete profile is a real, low-effort
  // engagement lever - Organisers reviewing applications see bio/genre/
  // style directly, so an artist who fills these out has a materially
  // better shot at approval.
  const completionChecks = [
    !!profile.bio?.trim(),
    profile.genre.length > 0,
    profile.styleTag.length > 0,
    !!profile.socialLinks && Object.values(profile.socialLinks).some((v) => !!v),
  ]
  const completionPercent = Math.round((completionChecks.filter(Boolean).length / completionChecks.length) * 100)

  const allReviews = profile.performances
    .flatMap((p) => p.reviews.map((r) => ({ ...r, eventTitle: p.event.title })))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  const avgRating = allReviews.length > 0 ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length : null

  // BUG-2610-022 - upcoming events first (soonest first), then past ones
  // (most recent first) under a "Past" divider.
  const { upcoming: upcomingApplications, past: pastApplications } = splitApplicationsByEventDate(profile.applications)
  const orderedApplications = [...upcomingApplications, ...pastApplications]

  // Recorded compensation/spend - these are off-platform promises between
  // Organiser and Artist (§4.5 "never tax the scene" model), NOT real
  // platform-processed money. Deliberately kept separate from Tips (once
  // tipping ships) rather than blended into one trust-implying total -
  // the platform never confirms this money actually changed hands.
  const totalCompensation = profile.performances
    .filter((p) => p.compensationType === 'PAID')
    .reduce((sum, p) => sum + (p.feeAmount || 0), 0)
  // B8 - a buy-in carried to a later slot of the same show counts once.
  const totalSpend = buyInSpendRupees(profile.performances)
  const netFigure = totalCompensation - totalSpend

  return (
    <>
      <SiteNav />
      <DashboardShell>
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '900px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 'var(--afa-space-32px)', flexWrap: 'wrap', gap: 'var(--afa-space-4)' }}>
            <div>
              {/* BUG-2609-018: was profile.name (the API's raw username
                  field) - this heading is the public-profile preview, same
                  fallback chain as the rest of the app. */}
              <PageTitle size="lg" style={{ marginBottom: 'var(--afa-space-6px)' }}>
                {profile.displayName || profile.name || profile.email}
              </PageTitle>
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.6 }}>
                {countText(locale, profile.followers.length, a.followersOne, a.followersOther)}
              </p>
            </div>
            {/* BUG-2609-010: Edit Profile/Corporate Inquiries/Browse Events
                (My Events, same href) are all now sidebar entries
                (DashboardShell's ARTIST ROLE_SECTIONS). */}
          </div>

          {/* Tour by Organiser (12 Aug) - pending consent invites, one per
              Tour (not per stop). Placed right after the header, same
              can't-miss-it priority as the corporate-inquiry inbox link. */}
          {tourInvites.length > 0 && (
            <div style={{ marginBottom: 'var(--afa-space-28px)', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-14px)' }}>
              {tourInvites.map((inv) => (
                <div key={inv.id} style={{ background: 'var(--afa-surface-raised)', border: '1px solid var(--afa-gold)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5) var(--afa-space-6)' }}>
                  <p style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 700, color: 'var(--afa-amber)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 'var(--afa-space-2)' }}>
                    {a.tourInvite}
                  </p>
                  <h3 style={{ fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-1)' }}>{inv.tour.title}</h3>
                  <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.7, marginBottom: 'var(--afa-space-10px)' }}>
                    {a.tourInviteBody.replace('{org}', inv.tour.organiser.orgName)}
                    {inv.tour.stops.length > 0 && ` — ${countText(locale, inv.tour.stops.length, a.tourStopsOne, a.tourStopsOther)}`}.
                  </p>
                  {inv.tour.stops.length > 0 && (
                    <ul style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.8, marginBottom: 'var(--afa-space-14px)', paddingLeft: 'var(--afa-space-18px)' }}>
                      {inv.tour.stops.map((s) => (
                        <li key={s.id}>{s.title} — {formatDate(s.date, 'medium', locale)}{s.venue ? `, ${s.venue.city}` : ''}</li>
                      ))}
                    </ul>
                  )}
                  <div style={{ display: 'flex', gap: 'var(--afa-space-10px)' }}>
                    <Button
                      variant="success"
                      size="md"
                      fullWidth={false}
                      onClick={() => respondToTourInvite(inv.id, true)}
                      disabled={respondingTour === inv.id}
                    >
                      {a.accept}
                    </Button>
                    <Button
                      variant="outline-error"
                      size="md"
                      fullWidth={false}
                      onClick={() => respondToTourInvite(inv.id, false)}
                      disabled={respondingTour === inv.id}
                    >
                      {a.decline}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Growth messaging for brand-new artists (Hitesh, 31 Jul feedback): a fresh
              profile with zero performances/followers/hype should read as "just the
              beginning", not as a flat empty state. Gated strictly on real zero
              numbers (not a low-but-nonzero score) so it never contradicts actual
              stats once the artist has any real activity. */}
          {profile.performances.length === 0 && profile.followers.length === 0 && (
            <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5) var(--afa-space-6)', marginBottom: 'var(--afa-space-6)', border: `1px solid ${fillSolidTint(0.15)}` }}>
              <p style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-1)' }}>
                {a.beginningTitle} <Icon name="music" size={16} style={INLINE_ICON_STYLE} />
              </p>
              <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.65, lineHeight: 1.5 }}>
                {a.beginningBody}
              </p>
            </div>
          )}

          {/* BUG-2612-005 - artists who went live before a genre was
              required have none, so genre filters never show them. */}
          {profile.genre.length === 0 && (
            <div data-testid="artist-add-genre-nudge" style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5) var(--afa-space-6)', marginBottom: 'var(--afa-space-6)', border: '1px solid var(--afa-gold)' }}>
              <p style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-1)' }}>
                {a.addGenreTitle}
              </p>
              <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.65, lineHeight: 1.5, marginBottom: 'var(--afa-space-2)' }}>
                {a.addGenreBody}
              </p>
              <Link href="/dashboard/artist/edit" style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-fill-solid)', textDecoration: 'none' }}>
                {a.addGenreLink}
              </Link>
            </div>
          )}

          {completionPercent < 100 && (
            <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5) var(--afa-space-6)', marginBottom: 'var(--afa-space-6)', border: '1px solid var(--afa-fill-tint)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--afa-space-10px)', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
                <span style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>{a.profileComplete.replace('{percent}', String(completionPercent))}</span>
                <Link href="/dashboard/artist/edit" style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-fill-solid)', textDecoration: 'none' }}>
                  {a.completeProfileLink}
                </Link>
              </div>
              <div style={{ height: '6px', borderRadius: 'var(--afa-radius-pill)', background: 'var(--afa-tint-08)', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${completionPercent}%`, background: 'var(--afa-fill-solid)', borderRadius: 'var(--afa-radius-pill)' }} />
              </div>
              <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginTop: 'var(--afa-space-2)' }}>
                {a.completeProfileHint}
              </p>
            </div>
          )}

          {/* Profile summary */}
          <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-6)', border: '1px solid var(--afa-tint-08)' }}>
            <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: profile.bio ? 0.8 : 0.4, marginBottom: 'var(--afa-space-4)', lineHeight: 1.6, fontStyle: profile.bio ? 'normal' : 'italic' }}>
              {profile.bio || a.noBio}
            </p>
            {(profile.genre.length > 0 || profile.styleTag.length > 0) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
                {profile.genre.map((g) => (
                  <span key={g} style={{ fontSize: 'var(--afa-text-small)', padding: '5px var(--afa-space-3)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-pill)', color: 'var(--afa-text-primary)' }}>{g}</span> // token-ok(spacing-literal): 5px odd value, no exact token (GEN-2609-107)
                ))}
                {profile.styleTag.map((s) => (
                  <span key={s} style={{ fontSize: 'var(--afa-text-small)', padding: '5px var(--afa-space-3)', background: FILL_SOLID_TINT, borderRadius: 'var(--afa-radius-pill)', color: 'var(--afa-fill-solid)' }}>{s}</span> // token-ok(spacing-literal): 5px odd value, no exact token (GEN-2609-107)
                ))}
              </div>
            )}
          </div>

          {/* Recorded Earnings - off-platform promises (§4.5), not real
              platform-processed money. Only shown once there's something
              to show, so a brand-new artist with zero performances doesn't
              see an empty ₹0/₹0/₹0 block. */}
          {(totalCompensation > 0 || totalSpend > 0) && (
            <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-6)', border: '1px solid var(--afa-tint-08)' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-6px)' }}>
                {a.earningsTitle}
              </h2>
              <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-18px)' }}>
                {a.earningsNote}
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--afa-space-4)' }}>
                <div>
                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{a.recordedCompensation}</p>
                  <p style={{ fontSize: 'var(--afa-text-subheading)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>{formatINR(totalCompensation)}</p>
                </div>
                <div>
                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{a.recordedSpend}</p>
                  <p style={{ fontSize: 'var(--afa-text-subheading)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>{formatINR(totalSpend)}</p>
                </div>
                <div>
                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{a.net}</p>
                  <p style={{ fontSize: 'var(--afa-text-subheading)', fontWeight: 700, color: netFigure >= 0 ? 'var(--afa-green-bright)' : 'var(--afa-error-bright)' }}>
                    {netFigure >= 0 ? '+' : '−'}{formatINR(Math.abs(netFigure))}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Reviews */}
          <div style={{ marginBottom: 'var(--afa-space-6)' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--afa-space-10px)', marginBottom: 'var(--afa-space-14px)' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>
                {a.reviewsTitle}
              </h2>
              {avgRating !== null && (
                <span data-afa-reviews-summary style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
                  <RatingStars rating={Math.round(avgRating * 10) / 10} label={a.ratingOutOf5.replace('{rating}', String(Math.round(avgRating * 10) / 10))} />{' '}
                  <span style={{ opacity: 0.6 }}>{avgRating.toFixed(1)} · {countText(locale, allReviews.length, a.reviewsCountOne, a.reviewsCountOther)}</span>
                </span>
              )}
            </div>
            {allReviews.length === 0 ? (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
                {a.noReviews}
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
                {allReviews.map((r) => {
                  const reply = r.reply || localReplies[r.id]
                  return (
                    <div key={r.id} style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-4) var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--afa-space-6px)', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
                        <RatingStars rating={r.rating} label={a.ratingOutOf5.replace('{rating}', String(r.rating))} style={{ fontSize: 'var(--afa-text-body)' }} />
                        <span style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>{r.eventTitle}</span>
                      </div>
                      {r.comment && (
                        <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.8, lineHeight: 1.5, marginBottom: 'var(--afa-space-6px)' }}>{r.comment}</p>
                      )}
                      <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.4, marginBottom: reply ? 'var(--afa-space-10px)' : 0 }}>
                        {r.user.displayName || r.user.name} · {formatDate(r.createdAt, 'medium', locale)}
                      </p>

                      {reply ? (
                        <div style={{ marginTop: 'var(--afa-space-1)', paddingTop: 'var(--afa-space-10px)', borderTop: '1px solid var(--afa-tint-06)' }}>
                          <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.85, lineHeight: 1.5 }}>
                            <strong>{a.yourReply}</strong> {reply.text}
                          </p>
                        </div>
                      ) : (
                        <div style={{ marginTop: 'var(--afa-space-10px)', paddingTop: 'var(--afa-space-10px)', borderTop: '1px solid var(--afa-tint-06)', display: 'flex', gap: 'var(--afa-space-2)' }}>
                          <input
                            type="text"
                            placeholder={a.replyPlaceholder}
                            value={replyDrafts[r.id] || ''}
                            onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                            maxLength={500}
                            style={{ flex: 1, padding: 'var(--afa-space-2) var(--afa-space-3)', borderRadius: 'var(--afa-radius-sm)', border: '1px solid var(--afa-border-resting)', fontSize: 'var(--afa-text-ui)', background: 'var(--afa-surface-raised)', color: 'var(--afa-text-primary)' }}
                          />
                          <Button
                            variant="primary"
                            size="sm"
                            fullWidth={false}
                            onClick={() => submitReply(r.id)}
                            disabled={replySubmitting === r.id || !(replyDrafts[r.id] || '').trim()}
                            style={{
                              padding: 'var(--afa-space-2) var(--afa-space-4)',
                              opacity: replySubmitting === r.id || !(replyDrafts[r.id] || '').trim() ? 0.6 : 1,
                            }}
                          >
                            {replySubmitting === r.id ? chrome.sending : a.reply}
                          </Button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Followers */}
          <div style={{ marginBottom: 'var(--afa-space-6)' }}>
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>
              {a.followersTitle}
            </h2>
            {profile.followers.length === 0 ? (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
                {a.noFollowers}
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)' }}>
                {profile.followers.map((f) => {
                  const label = f.user.displayName || f.user.name
                  return (
                    <div key={f.id} style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-3) var(--afa-space-4)', border: '1px solid var(--afa-tint-08)', display: 'flex', alignItems: 'center', gap: 'var(--afa-space-3)' }}>
                      <div style={{
                        width: '32px', height: '32px', borderRadius: '50%', background: 'var(--afa-fill-solid)', color: 'var(--afa-on-fill-solid)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--afa-text-ui)', fontWeight: 700, flexShrink: 0,
                      }}>
                        {label.charAt(0).toUpperCase()}
                      </div>
                      <span style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', fontWeight: 500 }}>{label}</span>
                      <span style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.4, marginLeft: 'auto' }}>
                        {a.followerSince.replace('{date}', formatDate(f.createdAt, 'medium', locale))}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* D3 - fees owed to me / buy-ins I owe, paid directly (renders nothing when none) */}
          <PerformanceDirectPay side="ARTIST" refreshKey={paymentsKey} onChanged={reloadProfile} />

          {/* Upcoming performances */}
          <div style={{ marginBottom: 'var(--afa-space-6)' }}>
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>
              {a.upcomingTitle}
            </h2>
            {upcoming.length === 0 ? (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>{a.noUpcoming}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
                {upcoming.map((p) => (
                  <div key={p.id} style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-4) var(--afa-space-5)', border: '1px solid var(--afa-tint-08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--afa-space-10px)' }}>
                    <div>
                      <p style={{ fontWeight: 600, fontSize: 'var(--afa-text-body-lg)', color: 'var(--afa-text-primary)' }}>{p.event.title}</p>
                      <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6 }}>
                        {formatDate(p.event.date, 'medium', locale)} · {formatClock(p.event.startTime)} · {p.event.venue ? `${p.event.venue.name}, ${p.event.venue.city}` : chrome.venueTbd}
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-10px)' }}>
                      <span style={{ fontSize: 'var(--afa-text-small)', fontWeight: 600, color: 'var(--afa-fill-solid)' }}>{a.slotLine.replace('{slot}', String(p.slot)).replace('{min}', String(p.duration))}</span>
                      {p.changeOffer?.open ? null : canCancel(p) ? (
                        <Button
                          variant="outline-error"
                          size="sm"
                          fullWidth={false}
                          onClick={() => cancelPerformance(p)}
                          disabled={cancelling === p.id}
                        >
                          {cancelling === p.id ? a.cancelling : chrome.cancel}
                        </Button>
                      ) : (
                        <span style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-primary)', opacity: 0.4 }} title={a.tooCloseToCancelHint}>
                          {a.tooCloseToCancel}
                        </span>
                      )}
                    </div>
                    {p.changeOffer?.open && (
                      <LineupChangeBox performanceId={p.id} offer={p.changeOffer} orgName={p.event.organiser?.orgName || ''} onDone={refreshAfterChange} />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Applications */}
          <div>
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>
              {a.applicationsTitle}
            </h2>
            {profile.applications.length === 0 ? (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
                {/* {link} sits where the language puts it. */}
                {a.noApplications.split('{link}')[0]}
                <Link href="/dashboard/artist/events" style={{ color: 'var(--afa-fill-solid)', fontWeight: 600 }}>{a.browseEventsLink}</Link>
                {a.noApplications.split('{link}')[1] ?? ''}
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
                {orderedApplications.map((app, i) => {
                  const shownStatus = displayApplicationStatus(app.status, app.event)
                  const appStyle = APPLICATION_STYLE[shownStatus] || APPLICATION_STYLE.PENDING
                  const isNavigatingThis = navigatingEventId === app.event.id
                  return (
                    <Fragment key={app.id}>
                    {i === upcomingApplications.length && pastApplications.length > 0 && (
                      <div data-afa-applications-past-divider style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-3)', marginTop: i > 0 ? 'var(--afa-space-2)' : 0 }}>
                        <p style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.18em', color: 'var(--afa-text-muted)', whiteSpace: 'nowrap' }}>{tr.common.pastDivider}</p>
                        <div style={{ height: 1, flex: 1, background: 'var(--afa-tint-08)' }} />
                      </div>
                    )}
                    <div
                      data-afa-application={app.id}
                      role="link"
                      tabIndex={0}
                      aria-busy={isNavigatingThis}
                      onClick={() => goToEvent(app.event.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          goToEvent(app.event.id)
                        }
                      }}
                      className="afa-focusable"
                      style={{
                        position: 'relative',
                        background: 'var(--afa-surface-raised)',
                        borderRadius: 'var(--afa-radius-lg)',
                        padding: 'var(--afa-space-4) var(--afa-space-5)',
                        border: '1px solid var(--afa-tint-08)',
                        cursor: navigatingEventId ? 'default' : 'pointer',
                        opacity: navigatingEventId && !isNavigatingThis ? 0.5 : 1,
                        transition: 'opacity 0.15s ease',
                      }}
                    >
                      {isNavigatingThis && (
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            zIndex: 2,
                            borderRadius: 'var(--afa-radius-lg)',
                            background: 'var(--afa-scrim)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <div
                            style={{
                              width: '22px',
                              height: '22px',
                              borderRadius: '50%',
                              border: '3px solid var(--afa-border-resting)',
                              borderTopColor: 'var(--afa-fill-solid)',
                              animation: 'afa-spin 0.7s linear infinite',
                            }}
                          />
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--afa-space-6px)', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
                        <p style={{ fontWeight: 600, fontSize: 'var(--afa-text-body-lg)', color: 'var(--afa-text-primary)' }}>{app.event.title}</p>
                        <span data-afa-status={shownStatus} style={{ fontSize: 'var(--afa-text-micro)', fontWeight: 700, textTransform: 'uppercase', padding: 'var(--afa-space-1) var(--afa-space-10px)', borderRadius: 'var(--afa-radius-pill)', background: appStyle.bg, color: appStyle.color }}>
                          {shownStatus === 'EVENT_CANCELLED' ? tr.common.applicationEventCancelled : shownStatus === 'CLOSED' ? tr.common.applicationClosed : applicationStatusLabel(app.status, chrome)}
                        </span>
                      </div>
                      <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6 }}>
                        {formatDate(app.event.date, 'medium', locale)} · {app.event.venue ? `${app.event.venue.name}, ${app.event.venue.city}` : chrome.venueTbd} · {a.byOrganiser.replace('{org}', app.event.organiser.orgName)}
                      </p>
                    </div>
                    </Fragment>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </main>
      </DashboardShell>
    </>
  )
}
