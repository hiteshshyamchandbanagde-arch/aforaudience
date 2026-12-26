'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import SiteNav from '@/components/SiteNav'
import PosterShareCard from '@/components/PosterShareCard'
import { useToast } from '@/components/Toast'
import { currentPathForVerify, errorWithVerifyAction } from '@/lib/phone-gate'
import BrandLoader from '@/components/BrandLoader'
import DashboardShell from '@/components/DashboardShell'
import Badge from '@/components/ui/Badge'
import Button from '@/components/ui/Button'
import { STATUS_TONE } from '@/lib/statusStyle'
import { formatClock, formatDate } from '@/lib/format-date'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { eventPriceLabel } from '@/components/EventCard'
import { isPastEvent } from '@/lib/application-status'
import { PageTitle } from '@/components/dashboard/PageTitle'
import { createLatestRequest, mayAutoApplyCity } from '@/lib/latest-request'
import Link from 'next/link'
import { gigState, type GigPerformance, type GigState } from '@/lib/artist-gig-state'
import { carryCredit, type CarryRow } from '@/lib/buyin-carry'
import { ARTIST_PAYMENTS_URL } from '@/lib/approval-push'
import { formatINR } from '@/lib/money-display'
import { isLineupFull } from '@/lib/public-lineup'
import { pickCity } from '@/lib/city-english'
import { guardSignIn } from '@/lib/sign-in-guard'
import OverlapTimesStep, { type OverlapStepData } from '@/components/OverlapTimesStep'
import { artistOverlapAction, isOpenApplication, type OverlapTimesInput } from '@/lib/artist-overlap'
import LineupChangeBox from '@/components/dashboard/LineupChangeBox'
import type { LineupChangeCard } from '@/lib/lineup-change-card'

interface EventItem {
  id: string
  title: string
  description: string
  type: string
  date: string
  startTime: string
  isFree: boolean
  ticketPrice: number | null
  priceFromTiers?: boolean
  defaultCompensationType: 'FREE' | 'PAID' | 'BUY_IN'
  defaultFeeAmount: number | null
  defaultBuyInAmount: number | null
  maxPerformers: number | null
  // 30 Nov 2026 - the +1 ask is shown on the card before the artist applies.
  plusOnesRequired?: number | null
  /** B5 - Buy-in payment mode (ONLINE / EITHER = taken online). */
  artistPaymentMode?: string | null
  lineup: { id: string }[]
  // 24 Dec - capacity count from GET /api/events (non-cancelled slots, unpaid buy-ins included).
  filledSlots: number
  venue: { name: string; city: string } | null
}

function compensationBadge(event: EventItem, a: Dictionary['artistDashboard']): { label: string; bg: string; color: string } {
  if (event.defaultCompensationType === 'PAID') {
    return { label: a.compPaid.replace('{amount}', `₹${event.defaultFeeAmount?.toLocaleString('en-IN') ?? '—'}`), ...STATUS_TONE.sage }
  }
  if (event.defaultCompensationType === 'BUY_IN') {
    return { label: a.compBuyIn.replace('{amount}', `₹${event.defaultBuyInAmount?.toLocaleString('en-IN') ?? '—'}`), ...STATUS_TONE.error }
  }
  return { label: a.compFree, bg: 'var(--afa-tint-06)', color: 'var(--afa-text-primary)' }
}

// Full lineups no longer hard-block applying - they queue as WAITLISTED
// instead (Hitesh's own admin note, 22 Jul). FCFS, promoted manually by
// the Organiser for now - no auto-cancellation-triggered promotion exists
// yet, that's a separate gap (see design.md 9.4).
function isEventFull(event: EventItem): boolean {
  // 24 Dec - the public lineup hides unpaid buy-ins, so its length is not capacity.
  return isLineupFull(event.maxPerformers, event.filledSlots)
}

// GEN-2610-007 - labels from t.artistDashboard; the stored status stays English.
const STATUS_LABEL: Record<string, { labelKey: 'statusPending' | 'statusApproved' | 'statusWaitlisted' | 'statusRejected'; color: string }> = {
  PENDING: { labelKey: 'statusPending', color: 'var(--afa-sage-bright)' },
  APPROVED: { labelKey: 'statusApproved', color: 'var(--afa-sage-bright)' },
  WAITLISTED: { labelKey: 'statusWaitlisted', color: 'var(--afa-amber)' },
  REJECTED: { labelKey: 'statusRejected', color: 'var(--afa-text-primary)' },
}

export default function BrowseEventsToApplyPage() {
  const { locale, t: tr } = useLocale()
  const a = tr.artistDashboard
  const chrome = tr.dashboardChrome
  const { data: session, status } = useSession()
  const router = useRouter()
  const [events, setEvents] = useState<EventItem[]>([])
  // BUG-2608-053 (follow-up from FEAT-2608-048) - this page had no city/
  // country filter at all, unlike the public Events browse and Venues
  // listing (FEAT-2608-036). Same pattern as (public)/events/page.tsx:
  // /api/events already accepts ?city= and filters server-side (indexed
  // via Venue_city_idx), and /api/venues/cities gives the full option
  // list regardless of the current filter, so the dropdown doesn't
  // narrow itself out of its own options.
  const [cities, setCities] = useState<{ city: string; country: string | null; label: string }[]>([])
  const [selectedCity, setSelectedCity] = useState('All Cities')
  const cityAutoAppliedRef = useRef(false)
  // BUG-2612-012 - set once the artist picks a city themselves, so a late
  // auto-apply (the location call answering after that) never undoes it.
  const userPickedCityRef = useRef(false)
  const [applicationStatus, setApplicationStatus] = useState<Record<string, string>>({})
  // Session 39 (Feedback ec6e4adf) - maps eventId -> this artist's own
  // Performance id, so the poster share card can be shown for their
  // active confirmed slot independent of the rest of the lineup filling.
  const [performanceIdByEvent, setPerformanceIdByEvent] = useState<Record<string, string>>({})
  // 23 Dec B2-C2 - approved-but-unpaid / withdrew, per event (src/lib/artist-gig-state.ts).
  const [gigByEvent, setGigByEvent] = useState<Record<string, GigState>>({})
  // B8 - a buy-in already paid online for the show (counts if approved again), paise per event.
  const [creditByEvent, setCreditByEvent] = useState<Record<string, number>>({})
  // Batch 4 C2 item 1 - the Stay / Leave box on a booked slot the organiser changed (server-built offer).
  const [changeByEvent, setChangeByEvent] = useState<Record<string, { performanceId: string; offer: Extract<LineupChangeCard, { open: true }>; orgName: string }>>({})
  const [profileKey, setProfileKey] = useState(0)
  // 23 Dec B2-C3 - the auto-applied home city had no events: show all
  // cities with a note. The filter keeps the home city; the list is the
  // last All Cities load (no extra request).
  const [emptyHomeCity, setEmptyHomeCity] = useState<string | null>(null)
  const autoCityRef = useRef<string | null>(null)
  const allCitiesEventsRef = useRef<EventItem[] | null>(null)
  const [loading, setLoading] = useState(true)
  // BUG-2610-002 - true only while the latest load failed, kept apart from
  // `events` so a failed load never reads as "no published events".
  // Bumping reloadKey re-runs the load (Retry). Same as /events (#717).
  const [loadFailed, setLoadFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const { showToast } = useToast()
  const [message, setMessage] = useState<Record<string, string>>({})
  const [applying, setApplying] = useState<string | null>(null)
  const [overlapStep, setOverlapStep] = useState<Record<string, OverlapStepData | null>>({})
  // Batch 4 B - the artist's own overlap requests per show applied to.
  const [overlapStatus, setOverlapStatus] = useState<Record<string, Array<{ status: string; show: string }>>>({})
  const loadOverlapStatus = async () => {
    const res = await fetch('/api/artist-overlap').catch(() => null)
    if (res?.ok) setOverlapStatus(await res.json())
  }
  useEffect(() => {
    if (session?.user) loadOverlapStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])
  const OVERLAP_STATUS_KEY: Record<string, 'overlapStatusWaiting' | 'overlapStatusApproved' | 'overlapStatusDeclined' | 'overlapStatusExpired'> = {
    PENDING: 'overlapStatusWaiting',
    APPROVED: 'overlapStatusApproved',
    DECLINED: 'overlapStatusDeclined',
    EXPIRED: 'overlapStatusExpired',
  }
  // Ask again (after a no) with different times: the same step, sent to /api/artist-overlap.
  const askAgain = async (eventId: string, overlapTimes?: OverlapTimesInput) => {
    setApplying(eventId)
    try {
      const res = await fetch('/api/artist-overlap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId, ...(overlapTimes ? { overlapTimes } : {}) }),
      })
      const data = await res.json()
      if (res.status === 409 && data.code === 'ARTIST_OVERLAP_TIMES') {
        setOverlapStep((prev) => ({ ...prev, [eventId]: data }))
        return
      }
      if (!res.ok) throw new Error(data.error || a.applyFailed)
      showToast(a.overlapSent, 'success')
      setOverlapStep((prev) => ({ ...prev, [eventId]: null }))
      await loadOverlapStatus()
    } catch (err: any) {
      showToast(err.message || a.applyFailed, 'error')
    } finally {
      setApplying(null)
    }
  }

  useEffect(() => {
    if (status === 'unauthenticated') {
      guardSignIn(router)
    }
  }, [status, router])

  // Cities list is independent of the current filter - always the full
  // set we have approved venues in, same source the public Events page
  // uses, so the dropdown never narrows itself out of its own options.
  useEffect(() => {
    fetch('/api/venues/cities')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data?.cities) setCities(data.cities) })
      .catch(() => {})
  }, [])

  // Apply the artist's resolved default location as a starting filter,
  // once, the moment we know it's a real option (validated against the
  // cities list first - same guard the public page uses so an unknown
  // or stale guess doesn't silently zero out the results).
  useEffect(() => {
    if (cityAutoAppliedRef.current) return
    if (cities.length === 0) return
    cityAutoAppliedRef.current = true
    const cityNames = cities.map((c) => c.city)
    fetch('/api/user/location')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        // 24 Dec - match the saved city by its English name ("नई दिल्ली" -> "New Delhi").
        const pick = pickCity(cityNames, data?.city)
        if (pick && mayAutoApplyCity({ userPicked: userPickedCityRef.current, current: latestCityRef.current, initial: 'All Cities', candidate: pick, options: cityNames })) {
          autoCityRef.current = pick
          setSelectedCity(pick)
        }
      })
      .catch(() => {})
  }, [cities])

  // BUG-2610-002 - the "All Cities" load and the load for the
  // auto-applied city overlap on most visits. Each run owns an
  // AbortController that its cleanup aborts, so only the load for the
  // current selectedCity may touch state; the ref closes the gap between
  // a city change committing and that (passive) cleanup running. Same
  // pattern as (public)/events/page.tsx (BUG-2609-077, #717).
  const latestCityRef = useRef(selectedCity)
  useLayoutEffect(() => {
    latestCityRef.current = selectedCity
  }, [selectedCity])
  // BUG-2612-012 - plus a request id per load: Retry and a late city
  // auto-apply can each start a load while another is out, and only the
  // newest one may write the list, the error or the spinner.
  const eventsRequestRef = useRef(createLatestRequest())
  const hasUser = !!session?.user
  useEffect(() => {
    if (!hasUser) return
    const controller = new AbortController()
    const city = selectedCity
    const requestId = eventsRequestRef.current.start()
    const isStale = () => controller.signal.aborted || !eventsRequestRef.current.isLatest(requestId) || latestCityRef.current !== city
    const fetchEvents = async () => {
      setLoading(true)
      setLoadFailed(false)
      try {
        const url = city === 'All Cities' ? '/api/events' : `/api/events?city=${encodeURIComponent(city)}`
        const eventsRes = await fetch(url, { signal: controller.signal })
        if (!eventsRes.ok) throw new Error('Failed to fetch events')
        const eventsData = await eventsRes.json()
        if (isStale()) return
        // BUG-2610-023 - Browse is for applying: upcoming events only. Past
        // lineups belong to the dashboard's history.
        const upcoming = eventsData.filter((e: EventItem) => !isPastEvent(e))
        // 23 Dec B2-C3 - the home city (auto-applied, not picked) has no
        // events: show every city with a note instead of an empty page.
        if (city === 'All Cities') allCitiesEventsRef.current = upcoming
        const fallback = allCitiesEventsRef.current
        if (upcoming.length === 0 && city !== 'All Cities' && city === autoCityRef.current && !userPickedCityRef.current && fallback && fallback.length > 0) {
          setEmptyHomeCity(city)
          setEvents(fallback)
          setLoading(false)
          return
        }
        setEmptyHomeCity(null)
        setEvents(upcoming)
        setLoading(false)
      } catch (err: any) {
        if (isStale() || err?.name === 'AbortError') return
        setLoadFailed(true)
        setLoading(false)
      }
    }
    fetchEvents()
    return () => controller.abort()
  }, [hasUser, selectedCity, reloadKey])

  // Applications/performances status is per-artist, not per-city - fetched
  // once per session, independent of the events filter above.
  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const profileRes = await fetch('/api/artists/me')
        if (profileRes.ok) {
          const profile = await profileRes.json()
          const statusMap: Record<string, string> = {}
          for (const a of profile.applications || []) {
            statusMap[a.event.id] = a.status
          }
          setApplicationStatus(statusMap)

          const perfMap: Record<string, string> = {}
          const rowsByEvent: Record<string, GigPerformance[]> = {}
          const changes: typeof changeByEvent = {}
          for (const p of profile.performances || []) {
            if (!p.cancelledAt) perfMap[p.event.id] = p.id
            if (!p.cancelledAt && p.changeOffer?.open) changes[p.event.id] = { performanceId: p.id, offer: p.changeOffer, orgName: p.event.organiser?.orgName || '' }
            rowsByEvent[p.event.id] = [...(rowsByEvent[p.event.id] || []), p]
          }
          setPerformanceIdByEvent(perfMap)
          setChangeByEvent(changes)
          const gigs: Record<string, GigState> = {}
          for (const [eventId, st] of Object.entries(statusMap)) gigs[eventId] = gigState(st, rowsByEvent[eventId] || [])
          setGigByEvent(gigs)
          const credits: Record<string, number> = {}
          for (const [eventId, rows] of Object.entries(rowsByEvent)) {
            const c = carryCredit(rows as unknown as CarryRow[])
            if (c) credits[eventId] = c.creditPaise
          }
          setCreditByEvent(credits)
        }
      } catch {
        // Non-fatal - the events list above still renders without this.
      }
    }

    if (session?.user) {
      fetchProfile()
    }
  }, [session, profileKey])

  const apply = async (eventId: string, overlapTimes?: OverlapTimesInput) => {
    setApplying(eventId)
    try {
      const res = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId, message: message[eventId] || '', ...(overlapTimes ? { overlapTimes } : {}) }),
      })
      const data = await res.json()
      // Batch 4 B - another show at this time: open the two-times step.
      if (res.status === 409 && data.code === 'ARTIST_OVERLAP_TIMES') {
        setOverlapStep((prev) => ({ ...prev, [eventId]: data }))
        return
      }
      if (!res.ok) {
        // BUG-2612-018 - a phone-gate 403 gets a "Verify now" action.
        throw errorWithVerifyAction(data.error || a.applyFailed, data, tr.addPhone.verifyNowAction, currentPathForVerify())
      }
      if (overlapTimes) {
        showToast(a.overlapSent, 'success')
        loadOverlapStatus()
      }
      setOverlapStep((prev) => ({ ...prev, [eventId]: null }))
      setApplicationStatus((prev) => ({ ...prev, [eventId]: data.status }))
      setGigByEvent((prev) => ({ ...prev, [eventId]: { kind: 'other' } }))
    } catch (err: any) {
      showToast(err.message || a.applyFailed, 'error', err.toastAction)
    } finally {
      setApplying(null)
    }
  }

  if (status === 'loading' || loading) return (<><SiteNav /><DashboardShell><BrandLoader label={chrome.loading} /></DashboardShell></>)
  if (!session) return (<><SiteNav /><DashboardShell>{null}</DashboardShell></>)

  return (
    <>
      <SiteNav />
      <DashboardShell>
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '760px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6)' }}>
          <PageTitle size="lg" style={{ marginBottom: 'var(--afa-space-2)' }}>
            {a.browseTitle}
          </PageTitle>
          <p style={{ fontSize: 'var(--afa-text-body-lg)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-4)' }}>
            {a.browseSubtitle}
          </p>

          <select
            value={selectedCity}
            onChange={(e) => {
              userPickedCityRef.current = true
              setEmptyHomeCity(null)
              setSelectedCity(e.target.value)
            }}
            style={{
              fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)',
              background: 'var(--afa-surface-raised)', border: '1px solid var(--afa-border-resting)',
              borderRadius: 'var(--afa-radius-pill)', padding: 'var(--afa-space-2) var(--afa-space-14px)', marginBottom: 'var(--afa-space-32px)', cursor: 'pointer',
            }}
          >
            {/* The value stays the "All Cities" sentinel; only the label is translated. */}
            <option value="All Cities">{a.allCities}</option>
            {cities.map((c) => (
              <option key={`${c.city}-${c.country ?? ''}`} value={c.city}>{c.label}</option>
            ))}
          </select>

          {emptyHomeCity && selectedCity === emptyHomeCity && !loadFailed && (
            <p data-afa-empty-home-city role="status" style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginTop: 'calc(-1 * var(--afa-space-4))', marginBottom: 'var(--afa-space-4)' }}>
              {a.noGigsInHomeCity.replace('{city}', emptyHomeCity)}
            </p>
          )}

          {loadFailed ? (
            // BUG-2610-002 - a failed load gets the error + Retry, never
            // the "no published events" copy below.
            <div role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--afa-space-3)', textAlign: 'center', padding: 'var(--afa-space-64px) var(--afa-space-6)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', border: '1px solid var(--afa-tint-08)' }}>
              <p style={{ fontSize: 'var(--afa-text-body-lg)', fontWeight: 600, color: 'var(--afa-text-primary)', margin: 0 }}>{tr.eventsPage.loadErrorTitle}</p>
              <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-muted)', margin: 0 }}>{tr.eventsPage.loadErrorSub}</p>
              <Button variant="outline-accent" size="pill-md" fullWidth={false} type="button" onClick={() => setReloadKey((k) => k + 1)}>
                {tr.eventsPage.retry}
              </Button>
            </div>
          ) : events.length === 0 ? (
            <div data-testid="artist-browse-empty" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--afa-space-3)', textAlign: 'center', padding: 'var(--afa-space-64px) var(--afa-space-6)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', border: '1px solid var(--afa-tint-08)' }}>
              {/* BUG-2610-020 - with a city picked, name it and offer every city. */}
              <p style={{ fontSize: 'var(--afa-text-body-lg)', color: 'var(--afa-text-primary)', opacity: 0.6, margin: 0 }}>
                {selectedCity === 'All Cities' ? tr.eventsPage.artistBrowseEmpty : tr.eventsPage.artistBrowseEmptyInCity.replace('{city}', selectedCity)}
              </p>
              {selectedCity !== 'All Cities' && (
                <Button variant="outline-accent" size="pill-md" fullWidth={false} type="button" onClick={() => setSelectedCity('All Cities')}>
                  {tr.eventsPage.emptyShowAllCities}
                </Button>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-4)' }}>
              {events.map((event) => {
                const gig = gigByEvent[event.id]
                // 23 Dec B2-C2 - after a withdrawal the Apply form is back ("Apply again").
                const withdrew = gig?.kind === 'withdrew'
                const existingStatus = withdrew ? undefined : applicationStatus[event.id]
                const comp = compensationBadge(event, a)
                const full = isEventFull(event)
                return (
                  <div key={event.id} data-afa-browse-event={event.id} style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: '22px', border: '1px solid var(--afa-tint-08)' }}>{/* token-ok(spacing-literal): 22px used under 10 times, no exact token (GEN-2609-107) */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--afa-space-2)', gap: 'var(--afa-space-10px)', flexWrap: 'wrap' }}>
                      <div>
                        <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-lead)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>{event.title}</h3>
                        <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6, marginTop: 'var(--afa-space-2px)' }}>
                          {formatDate(event.date, 'medium', locale)} · {formatClock(event.startTime)} · {event.venue ? `${event.venue.name}, ${event.venue.city}` : chrome.venueTbd}
                        </p>
                      </div>
                      <span style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
                        {a.audiencePays.replace('{price}', event.isFree ? a.free : eventPriceLabel(event, tr))}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap', marginBottom: 'var(--afa-space-3)' }}>
                      <Badge variant="pill" tone={comp} data-afa-compensation={event.defaultCompensationType ?? 'FREE'}>{comp.label}</Badge>
                      {full && !existingStatus && (
                        <Badge variant="pill" tone={{ bg: 'var(--afa-tint-06)', color: 'var(--afa-text-primary)' }}>
                          {a.lineupFull}
                        </Badge>
                      )}
                    </div>

                    {/* §9.4 low-risk fix identified 29 Jul, session 47 - the
                        Buy-in badge above previously only carried this
                        disclaimer on the artist's own dashboard (§4.5); a
                        real user-facing expectation gap since this is the
                        first place an artist actually sees the amount,
                        before ever applying. Same wording used on the
                        dashboard's "Recorded Earnings" section, for
                        consistency. */}
                    {/* QA walkthrough 30 Nov 2026 - say who pays whom (Paid is paid
                        directly by the organiser) and show the +1 ask up front. */}
                    {event.defaultCompensationType === 'PAID' && (
                      <p data-afa-paid-note style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.55, marginTop: 'calc(-1 * var(--afa-space-6px))', marginBottom: 'var(--afa-space-3)' }}>
                        {a.paidNote}
                      </p>
                    )}
                    {(event.plusOnesRequired ?? 0) > 0 && (
                      <p data-afa-plus-ones-required={event.plusOnesRequired} style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', fontWeight: 600, marginTop: 'calc(-1 * var(--afa-space-6px))', marginBottom: 'var(--afa-space-3)' }}>
                        {a.bringSupporters.replace('{n}', String(event.plusOnesRequired))}
                      </p>
                    )}
                    {event.defaultCompensationType === 'BUY_IN' && (
                      <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.55, marginTop: 'calc(-1 * var(--afa-space-6px))', marginBottom: 'var(--afa-space-3)' }}>
                        {/* B8 - online buy-in: no "pay directly / not processed" wording. */}
                        {event.artistPaymentMode === 'ONLINE' || event.artistPaymentMode === 'EITHER' ? <span data-afa-buyin-online-note>{a.buyInOnlineNote}</span> : a.buyInNote}
                      </p>
                    )}

                    <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.7, marginBottom: 'var(--afa-space-14px)' }}>{event.description}</p>

                    {overlapStep[event.id] ? (
                      <OverlapTimesStep
                        data={overlapStep[event.id]!}
                        a={a}
                        locale={locale}
                        busy={applying === event.id}
                        onSend={(times) => (existingStatus ? askAgain(event.id, times) : apply(event.id, times))}
                        onCancel={() => setOverlapStep((prev) => ({ ...prev, [event.id]: null }))}
                      />
                    ) : existingStatus && gig?.kind === 'approvedUnpaid' ? (
                      // 23 Dec B2-C2 - approved but the buy-in is unpaid: pay first, no poster yet.
                      <div data-afa-gig-approved-unpaid style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 'var(--afa-space-10px)' }}>
                        <span style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-amber)' }}>
                          {(gig.dueBy ? a.gigApprovedPayBy.replace('{date}', formatDate(gig.dueBy, 'dateTime', locale)) : a.gigApprovedPay).replace('{amount}', formatINR(gig.amount))}
                        </span>
                        <Link href={ARTIST_PAYMENTS_URL} data-afa-gig-go-pay style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-fill-solid)' }}>
                          {a.gigGoToPayment}
                        </Link>
                      </div>
                    ) : existingStatus ? (
                      <>
                        <span style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: STATUS_LABEL[existingStatus]?.color || 'var(--afa-text-primary)' }}>
                          {STATUS_LABEL[existingStatus] ? a[STATUS_LABEL[existingStatus].labelKey] : existingStatus}
                        </span>
                        {/* Batch 4 B2 - also WAITLISTED; booked elsewhere since applying (NEEDS_TIMES) or a show moved (MOVED). */}
                        {isOpenApplication(existingStatus) && (overlapStatus[event.id] ?? []).length > 0 && (() => {
                          const list = overlapStatus[event.id] ?? []
                          const action = artistOverlapAction(list.map((o) => o.status))
                          return (
                            <div data-afa-overlap-card style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 'var(--afa-space-1)', marginTop: 'var(--afa-space-2)' }}>
                              {list.map((o, i) => (
                                <span key={i} data-afa-overlap-status={o.status} style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', fontWeight: o.status === 'NEEDS_TIMES' || o.status === 'MOVED' ? 600 : undefined }}>
                                  {o.status === 'NEEDS_TIMES'
                                    ? a.overlapNeedsTimes.replace('{show}', o.show)
                                    : o.status === 'MOVED'
                                      ? a.overlapMovedArtist
                                      : a.overlapStatusLine.replace('{show}', o.show).replace('{status}', OVERLAP_STATUS_KEY[o.status] ? a[OVERLAP_STATUS_KEY[o.status]] : o.status)}
                                </span>
                              ))}
                              {action && (
                                <Button
                                  variant="outline-accent"
                                  size="sm"
                                  fullWidth={false}
                                  data-afa-overlap-ask-again={action === 'askAgain' ? '' : undefined}
                                  data-afa-overlap-give-times={action === 'give' ? '' : undefined}
                                  data-afa-overlap-change-times={action === 'change' ? '' : undefined}
                                  disabled={applying === event.id}
                                  onClick={() => askAgain(event.id)}
                                  style={{ minHeight: '44px' }}
                                >
                                  {action === 'give' ? a.overlapGiveTimes : action === 'askAgain' ? a.overlapAskAgain : a.overlapChangeTimes}
                                </Button>
                              )}
                            </div>
                          )
                        })()}
                        {changeByEvent[event.id] && (
                          <div style={{ marginTop: 'var(--afa-space-14px)' }}>
                            <LineupChangeBox
                              performanceId={changeByEvent[event.id].performanceId}
                              offer={changeByEvent[event.id].offer}
                              orgName={changeByEvent[event.id].orgName}
                              onDone={() => setProfileKey((n) => n + 1)}
                            />
                          </div>
                        )}
                        {performanceIdByEvent[event.id] && (
                          <div style={{ marginTop: 'var(--afa-space-14px)' }}>
                            <PosterShareCard
                              src={`/api/posters/artist/${performanceIdByEvent[event.id]}`}
                              filename={`${event.title}-my-poster.png`}
                              title={a.posterTitle.replace('{title}', event.title)}
                            />
                          </div>
                        )}
                      </>
                    ) : (
                      <div>
                        {withdrew && (
                          <p data-afa-gig-withdrew style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-10px)' }}>
                            {a.gigWithdrewOn.replace('{date}', formatDate(gig.at, 'medium', locale))}
                          </p>
                        )}
                        {withdrew && (creditByEvent[event.id] ?? 0) > 0 && (
                          <p data-afa-gig-carry-credit style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-10px)' }}>
                            {a.carryApplyNotice.replace('{amount}', formatINR(creditByEvent[event.id] / 100))}
                          </p>
                        )}
                        <textarea
                          value={message[event.id] || ''}
                          onChange={(e) => setMessage((prev) => ({ ...prev, [event.id]: e.target.value }))}
                          placeholder={a.notePlaceholder}
                          rows={2}
                          style={{ width: '100%', padding: 'var(--afa-space-10px) var(--afa-space-3)', borderRadius: 'var(--afa-radius-sm)', border: '1px solid var(--afa-border-resting)', fontSize: 'var(--afa-text-ui)', marginBottom: 'var(--afa-space-10px)', resize: 'vertical' as const, background: 'var(--afa-surface-raised)', color: 'var(--afa-text-primary)' }}
                        />
                        <Button
                          variant="primary"
                          size="sm"
                          fullWidth={false}
                          onClick={() => apply(event.id)}
                          data-afa-apply={full ? 'waitlist' : 'apply'}
                          disabled={applying === event.id}
                          // BUG-2610-023 - colour, fill and border are set only for
                          // the outlined Join Waitlist. An explicit `background:
                          // undefined` key used to override the primary variant's
                          // fill (Button spreads `style` last), leaving Apply to
                          // Perform as dark text on no fill.
                          style={{
                            fontSize: 'var(--afa-text-ui)',
                            ...(full ? { color: 'var(--afa-text-primary)', background: 'transparent', border: '1.5px solid var(--afa-tint-20)' } : {}),
                            padding: 'var(--afa-space-2) var(--afa-space-5)',
                            opacity: applying === event.id ? 0.6 : 1,
                          }}
                        >
                          {applying === event.id ? a.submitting : full ? a.joinWaitlist : withdrew ? a.applyAgain : a.applyToPerform}
                        </Button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </main>
      </DashboardShell>
    </>
  )
}
