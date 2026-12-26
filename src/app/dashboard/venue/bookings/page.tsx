'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import SiteNav from '@/components/SiteNav'
import { useToast } from '@/components/Toast'
import BrandLoader from '@/components/BrandLoader'
import MessageButton from '@/components/MessageButton'
import DashboardShell from '@/components/DashboardShell'
import DirectPayBookings from '@/components/dashboard/DirectPayBookings'
import RefundsWaitingBanner from '@/components/dashboard/RefundsWaitingBanner'
import { PageHead, Card, StatusPill, Button, IconCheck, IconX, ErrorBanner, type StatusPillTone } from '@/components/dashboard/VenuePortalUI'
import SharedButton from '@/components/ui/Button'
import { calendarDate, formatDate } from '@/lib/format-date'
import { venueRevenueTiles } from '@/lib/venue-revenue-tiles'
import { groupVenueBookings } from '@/lib/venue-bookings-groups'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { countText } from '@/lib/i18n/plural'
import { StatLabel } from '@/components/dashboard/PageTitle'
import { formatINR } from '@/lib/money-display'
import { venueAcceptToastKey, fillAwaitingPaymentToast } from '@/lib/direct-pay-honesty'
import VenueTurnLine from '@/components/dashboard/VenueTurnLine'
import { timesChangedAfterAcceptance } from '@/lib/venue-hire-snapshot'
import { pendingCardLine, bookingDays, capacityWarning, primaryAction } from '@/lib/venue-pending-card'
import { Icon, INLINE_ICON_STYLE } from '@/components/Icon'
import { useConfirm } from '@/components/ConfirmDialog'
import { localisedConfirm } from '@/lib/confirm-action-copy'
import { refreshBadgeCounts } from '@/lib/badge-refresh'
import { guardSignIn } from '@/lib/sign-in-guard'

interface BookingRequest {
  id: string
  fromDate: string
  toDate: string
  amount: number
  status: string
  createdAt: string
  // BUG-2612-019 - capacity/rate and event times/seats feed the pending card line and the capacity warning.
  venue: { id: string; name: string; city: string; capacity?: number | null; rateType?: string | null; hourlyRate?: number | null; dailyRate?: number | null; minDurationHours?: number | null }
  organiser: { orgName: string }
  event: { id: string; title: string; date: string; startTime?: string | null; endTime?: string | null; totalSeats?: number | null } | null
  // D2 - set on direct-payment bookings (shown in the DirectPayBookings panel).
  directPayStatus?: string | null
  // BUG-2612-047 - the stored hours/rate snapshot (null on old rows).
  durationHours?: number | null
  snapshotHourlyRate?: number | null
  agreedRateType?: string | null
  expiresAt?: string | null
}

const STATUS_TONE: Record<string, StatusPillTone> = {
  PENDING: 'gold',
  CONFIRMED: 'sage',
  CANCELLED: 'error',
  REFUNDED: 'muted',
}

// The status words, by the stored status (which stays English).
function statusLabel(status: string, v: Dictionary['venueDashboard']['bookings']) {
  if (status === 'PENDING') return v.statusPending
  if (status === 'CONFIRMED') return v.statusConfirmed
  if (status === 'CANCELLED') return v.statusCancelled
  if (status === 'REFUNDED') return v.statusRefunded
  return status.toLowerCase()
}

/** Sunday-first one-letter weekday names in the UI language (4 Jan 2026 is a Sunday). */
function weekdayInitials(locale: string) {
  const f = new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' })
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2026, 0, 4 + i))))
}

export default function VenueBookingsPage() {
  const { locale, t: tr } = useLocale()
  const v = tr.venueDashboard.bookings
  const confirmAction = useConfirm()
  const chrome = tr.dashboardChrome
  const { data: session, status } = useSession()
  const router = useRouter()
  const [bookings, setBookings] = useState<BookingRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const { showToast } = useToast()
  const [actingOn, setActingOn] = useState<string | null>(null)
  const [cashOnlyFor, setCashOnlyFor] = useState<string | null>(null)
  const [directPayTick, setDirectPayTick] = useState(0)
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  // BUG-2612-019 - phone only: the month calendar starts collapsed.
  const [calendarOpen, setCalendarOpen] = useState(false)
  // BUG-2612-019 - does the owner have a UPI ID or QR? null = not known yet (today's buttons until it is).
  const [hasUpi, setHasUpi] = useState<boolean | null>(null)
  // BUG-2612-040 - the owner's first venue, for the empty state's Share / Check rates links.
  const [firstVenueId, setFirstVenueId] = useState<string | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') {
      guardSignIn(router)
    }
  }, [status, router])

  const fetchBookings = async () => {
    try {
      const res = await fetch('/api/venues/my-bookings')
      if (!res.ok) throw new Error(v.loadFailed)
      const data = await res.json()
      setBookings(data)
    } catch (err: any) {
      setLoadError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (session?.user) {
      fetchBookings()
      // BUG-2612-019 - read UPI the way Edit Your Profile does.
      fetch('/api/venue-owners/me')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) setHasUpi(Boolean(d.upiId || d.upiQrUrl)) })
        .catch(() => {})
      fetch('/api/venues/my-venues')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (Array.isArray(d) && d[0]?.id) setFirstVenueId(d[0].id) })
        .catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  // BUG-2612-021 - the organiser marks a direct payment as paid on their
  // phone; when the owner comes back to this tab (push tapped, app switched),
  // refetch so "Payment marked" shows without F5. There is no in-app push
  // event, so visibilitychange is the signal.
  useEffect(() => {
    if (!session?.user) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      fetchBookings()
      setDirectPayTick((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  const respond = async (bookingId: string, newStatus: 'CONFIRMED' | 'CANCELLED', cashOnly = false) => {
    // BUG-2612-035 - confirm / reject a booking request asks first, naming the organiser and date.
    const target = bookings.find((b) => b.id === bookingId)
    if (target) {
      const accept = newStatus === 'CONFIRMED'
      const ok = await confirmAction(localisedConfirm(
        accept ? 'accept' : 'decline',
        accept ? tr.common.confirmAcceptRequest : tr.common.confirmDeclineRequest,
        { name: target.organiser.orgName, date: formatDate(target.fromDate, 'medium', locale) },
        accept ? (cashOnly ? tr.venueDirectPay.acceptCashOnly : v.confirm) : v.reject,
      ))
      if (!ok) return
    }
    setActingOn(bookingId)
    try {
      const res = await fetch(`/api/venue-bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus, ...(cashOnly ? { cashOnly: true } : {}) }),
      })
      if (!res.ok) {
        // D2 - accepting with payments off needs a UPI ID, or cash only.
        const body = await res.json().catch(() => ({}))
        if (body.code === 'UPI_REQUIRED') {
          setCashOnlyFor(bookingId)
          throw new Error(tr.venueDirectPay.upiRequired)
        }
        throw new Error(v.updateFailed)
      }
      // BUG-2612-021 - only a booking the server really CONFIRMED says
      // "Booking confirmed."; a direct-pay accept is waiting for the money.
      const saved = await res.json().catch(() => null)
      const booking = bookings.find((b) => b.id === bookingId)
      setCashOnlyFor(null)
      await fetchBookings()
      // BUG-2612-038 - the sidebar / tab badge recounts without a reload.
      refreshBadgeCounts()
      setDirectPayTick((n) => n + 1)
      const key = venueAcceptToastKey(newStatus, cashOnly, saved)
      showToast(
        key === 'awaitingPaymentToast'
          ? fillAwaitingPaymentToast(v.awaitingPaymentToast, booking?.organiser.orgName ?? v.theOrganiser, saved?.amount ?? booking?.amount ?? 0)
          : v[key],
        'success'
      )
    } catch (err: any) {
      showToast(err.message || v.updateFailed, 'error')
    } finally {
      setActingOn(null)
    }
  }

  // BUG-2612-040 - share the public venue page: the phone's share sheet, else copy the link.
  const shareVenue = async () => {
    if (!firstVenueId) return
    const url = `${window.location.origin}/venues/${firstVenueId}`
    try {
      if (navigator.share) {
        await navigator.share({ url })
        return
      }
      await navigator.clipboard.writeText(url)
      showToast(v.linkCopied, 'success')
    } catch {
      // Share sheet dismissed or clipboard blocked: nothing to undo.
    }
  }

  if (status === 'loading' || loading) return (<><SiteNav /><DashboardShell><BrandLoader label={chrome.loading} /></DashboardShell></>)
  if (!session) return (<><SiteNav /><DashboardShell>{null}</DashboardShell></>)

  // D2 - an accepted direct-payment booking is still PENDING until the
  // owner confirms receipt; it lives in the DirectPayBookings panel.
  // BUG-2612-043 - each booking once: direct-pay ones live in that panel; the
  // rest split by EVENT date into Upcoming and Past (not by status).
  const { pending, upcoming, past } = groupVenueBookings(bookings)

  // F3 / BUG-2612-004 - revenue tiles (gross; by IST event month). Pending
  // value also counts accepted-but-unpaid direct-pay bookings.
  const { thisMonthRevenue, totalRevenue, pendingValue } = venueRevenueTiles(bookings)

  // F3 - month calendar. Multi-day (Daily-rate) bookings are only marked
  // on their start date (fromDate) for simplicity, not every day they span.
  const bookingsByDate: Record<string, BookingRequest[]> = {}
  bookings.forEach((b) => {
    const key = new Date(b.fromDate).toDateString()
    if (!bookingsByDate[key]) bookingsByDate[key] = []
    bookingsByDate[key].push(b)
  })

  const monthStart = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1)
  const monthEnd = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0)
  const leadingBlanks = monthStart.getDay()
  const daysInMonth = monthEnd.getDate()
  const calendarCells: (Date | null)[] = [
    ...Array(leadingBlanks).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), i + 1)),
  ]

  // BUG-2612-019 - bookings starting in the shown month, for the phone toggle line.
  const monthBookingCount = bookings.filter((b) => {
    const d = new Date(b.fromDate)
    return d.getFullYear() === calendarMonth.getFullYear() && d.getMonth() === calendarMonth.getMonth()
  }).length

  const CAL_STATUS_DOT: Record<string, string> = {
    PENDING: 'var(--afa-amber)',
    CONFIRMED: 'var(--afa-sage)',
    CANCELLED: 'var(--afa-error)',
    REFUNDED: 'var(--afa-gray-taupe)',
  }

  return (
    <>
      <SiteNav />
      <DashboardShell>
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-page)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '960px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6) var(--afa-space-80px)' }}>
          <div>
            <PageHead
              eyebrow={v.eyebrow}
              title={v.title}
              description={v.description}
            />
          </div>

          {loadError && (
            <ErrorBanner style={{ marginBottom: 'var(--afa-space-6)' }}>{loadError}</ErrorBanner>
          )}

          {/* BUG-2612-019 - Needs your action: the pending list, first on the page; hidden when empty. */}
          {pending.length > 0 && (
          <div data-afa-section-wrap="needs-action" style={{ marginBottom: 'var(--afa-space-32px)' }}>
            <h2 data-afa-section="pending" style={{ fontFamily: 'var(--font-ui)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 500, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>
              {v.needsAction} ({pending.length})
            </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-3)' }}>
                {pending.map((b) => (
                  <Card key={b.id} data-afa-owner-pending-card style={{ padding: 'var(--afa-space-5)' }}>
                    {/* GEN-2612-018 - orange: the owner's turn to accept or reject. */}
                    <VenueTurnLine
                      booking={b}
                      viewer="VENUE_OWNER"
                      ownerName={b.venue.name}
                      timesChanged={timesChangedAfterAcceptance(b, b.venue, b.event?.startTime, b.event?.endTime)}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--afa-space-10px)', flexWrap: 'wrap', marginBottom: 'var(--afa-space-10px)' }}>
                      <div>
                        <p style={{ fontWeight: 600, fontSize: 'var(--afa-text-title)', color: 'var(--afa-text-primary)', margin: 0 }}>{b.event?.title || v.untitledEvent}</p>
                        <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginTop: 'var(--afa-space-2px)' }}>
                          {v.requestLine.replace('{venue}', b.venue.name).replace('{city}', b.venue.city).replace('{organiser}', b.organiser.orgName)}
                        </p>
                      </div>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-title)', color: 'var(--afa-amber)' }}>{formatINR(b.amount)}</span>
                    </div>
                    {/* BUG-2612-019 - date · time range · rate maths, e.g. "27 Dec 2026 · 20:00–23:00 · 3 hr × ₹2,500 = ₹7,500". */}
                    <p data-afa-pending-line style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-4)' }}>
                      <Icon name="calendar" size={14} style={{ ...INLINE_ICON_STYLE, marginRight: '0.25em' }} />{pendingCardLine({
                        date: formatDate(b.fromDate, 'medium', locale) + (b.fromDate !== b.toDate ? ` – ${formatDate(b.toDate, 'medium', locale)}` : ''),
                        startTime: b.event?.startTime,
                        endTime: b.event?.endTime,
                        rateType: b.venue.rateType,
                        hourlyRate: b.venue.hourlyRate,
                        dailyRate: b.venue.dailyRate,
                        minDurationHours: b.venue.minDurationHours,
                        days: bookingDays(b.fromDate, b.toDate),
                        amount: b.amount,
                        durationHours: b.durationHours,
                        snapshotHourlyRate: b.snapshotHourlyRate,
                      }, { hr: v.unitHr, day: v.unitDay, days: v.unitDays })}
                    </p>
                    {(() => {
                      const warning = capacityWarning(b.event?.totalSeats, b.venue.capacity, v.capacityWarning)
                      return warning ? (
                        <p data-afa-capacity-warning role="note" style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-amber)', marginTop: 'calc(-1 * var(--afa-space-2))', marginBottom: 'var(--afa-space-4)' }}>
                          {warning}
                        </p>
                      ) : null
                    })()}
                    <div style={{ display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                      {hasUpi !== null && primaryAction(hasUpi) === 'CASH_ONLY' ? (
                        // BUG-2612-019 - no UPI ID: accepting online would fail with UPI_REQUIRED, so cash only is the primary action.
                        <Button data-afa-accept-cash-only data-afa-primary onClick={() => respond(b.id, 'CONFIRMED', true)} disabled={actingOn === b.id} style={{ padding: 'var(--afa-space-2) var(--afa-space-18px)', fontSize: 'var(--afa-text-ui)', opacity: actingOn === b.id ? 0.6 : 1 }}>
                          <IconCheck /> {tr.venueDirectPay.acceptCashOnly}
                        </Button>
                      ) : (
                        <Button data-afa-primary onClick={() => respond(b.id, 'CONFIRMED')} disabled={actingOn === b.id} style={{ padding: 'var(--afa-space-2) var(--afa-space-18px)', fontSize: 'var(--afa-text-ui)', opacity: actingOn === b.id ? 0.6 : 1 }}>
                          <IconCheck /> {v.confirm}
                        </Button>
                      )}
                      <Button variant="outline" onClick={() => respond(b.id, 'CANCELLED')} disabled={actingOn === b.id} style={{ padding: 'var(--afa-space-2) var(--afa-space-18px)', fontSize: 'var(--afa-text-ui)', opacity: actingOn === b.id ? 0.6 : 1 }}>
                        <IconX /> {v.reject}
                      </Button>
                      {hasUpi === false && (
                        <SharedButton variant="text-link" href="/dashboard/venue/edit" data-afa-add-upi style={{ fontSize: 'var(--afa-text-ui)' }}>
                          {v.addUpiLink}
                        </SharedButton>
                      )}
                      {hasUpi !== false && cashOnlyFor === b.id && (
                        <Button variant="outline" data-afa-accept-cash-only onClick={() => respond(b.id, 'CONFIRMED', true)} disabled={actingOn === b.id} style={{ padding: 'var(--afa-space-2) var(--afa-space-18px)', fontSize: 'var(--afa-text-ui)' }}>
                          {tr.venueDirectPay.acceptCashOnly}
                        </Button>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
          </div>
          )}

          <RefundsWaitingBanner scope="owner" />
          <DirectPayBookings key={directPayTick} side="VENUE_OWNER" onChange={fetchBookings} />

          {/* BUG-2612-040 - no bookings ever: a short guide card instead of three ₹0 tiles. */}
          {bookings.length === 0 && !loadError ? (
            <Card data-afa-bookings-empty style={{ padding: 'var(--afa-space-5) var(--afa-space-6)', marginBottom: 'var(--afa-space-5)' }}>
              <h2 style={{ fontFamily: 'var(--font-ui)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 500, color: 'var(--afa-text-primary)', margin: '0 0 var(--afa-space-2)' }}>{v.emptyTitle}</h2>
              <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', margin: '0 0 var(--afa-space-4)' }}>{v.emptyBody}</p>
              <div style={{ display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
                {firstVenueId && (
                  <Button data-afa-empty-share onClick={shareVenue} style={{ padding: 'var(--afa-space-2) var(--afa-space-18px)', fontSize: 'var(--afa-text-ui)' }}>
                    {v.shareVenueLink}
                  </Button>
                )}
                <SharedButton variant="outline" href={firstVenueId ? `/dashboard/venue/${firstVenueId}/edit` : '/dashboard/venue'} data-afa-empty-edit style={{ fontSize: 'var(--afa-text-ui)' }}>
                  {v.checkRatesPhotos}
                </SharedButton>
              </div>
            </Card>
          ) : (
            /* F3 - Revenue summary */
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 'var(--afa-space-14px)', marginBottom: 'var(--afa-space-5)' }}>
              {[
                { key: 'this-month', label: v.thisMonth, value: thisMonthRevenue, sub: tr.common.byEventDate },
                { key: 'total-confirmed', label: v.totalConfirmed, value: totalRevenue, sub: null },
                { key: 'pending-value', label: v.pendingValue, value: pendingValue, sub: null },
              ].map((s) => (
                <Card key={s.key} data-afa-stat={s.key} style={{ padding: 'var(--afa-space-18px) var(--afa-space-5)' }}>
                  <StatLabel style={{ margin: '0 0 var(--afa-space-2)' }}>{s.label}</StatLabel>
                  <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-heading)', color: 'var(--afa-text-primary)', margin: 0 }}>{formatINR(s.value)}</p>
                  {s.sub && <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-muted)', margin: 'var(--afa-space-1) 0 0' }}>{s.sub}</p>}
                </Card>
              ))}
            </div>
          )}

          {/* F3 - Calendar */}
          <Card style={{ padding: 'var(--afa-space-5) var(--afa-space-6)', marginBottom: 'var(--afa-space-5)' }}>
            {/* BUG-2612-019 - phone (< 640px): one-line toggle; the calendar below is collapsed until it is tapped. Desktop: hidden, calendar always shown. */}
            <style>{`
              .afa-cal-toggle { display: none; }
              @media (max-width: 639px) {
                .afa-cal-toggle { display: block; }
                .afa-cal-body[data-collapsed="true"] { display: none; }
                .afa-cal-body[data-collapsed="false"] { margin-top: var(--afa-space-4); }
              }
            `}</style>
            <div className="afa-cal-toggle">
            <SharedButton
              variant="disclosure"
              data-afa-calendar-toggle
              aria-expanded={calendarOpen}
              onClick={() => setCalendarOpen((o) => !o)}
              style={{ width: '100%', justifyContent: 'space-between', alignItems: 'center', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}
            >
              <span>{countText(locale, monthBookingCount, v.calendarToggleOne, v.calendarToggle).replace('{month}', formatDate(calendarDate(calendarMonth.getFullYear(), calendarMonth.getMonth()), 'monthYear', locale))}</span>
              <span aria-hidden="true">{calendarOpen ? '\u25B4' : '\u25BE'}</span>
            </SharedButton>
            </div>
            <div className="afa-cal-body" data-afa-calendar-body data-collapsed={calendarOpen ? 'false' : 'true'}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--afa-space-4)' }}>
                <SharedButton
                  variant="icon"
                  onClick={() => { setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)); setSelectedDay(null) }}
                  aria-label={v.prevMonth}
                  style={{ fontSize: 'var(--afa-text-title)', color: 'var(--afa-text-secondary)', padding: 'var(--afa-space-1) var(--afa-space-2)' }}
                >
                  ←
                </SharedButton>
                <p style={{ fontFamily: 'var(--font-ui)', fontSize: 'var(--afa-text-title)', fontWeight: 500, color: 'var(--afa-text-primary)', margin: 0 }}>
                  {formatDate(calendarDate(calendarMonth.getFullYear(), calendarMonth.getMonth()), 'monthYear', locale)}
                </p>
                <SharedButton
                  variant="icon"
                  onClick={() => { setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)); setSelectedDay(null) }}
                  aria-label={v.nextMonth}
                  style={{ fontSize: 'var(--afa-text-title)', color: 'var(--afa-text-secondary)', padding: 'var(--afa-space-1) var(--afa-space-2)' }}
                >
                  →
                </SharedButton>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 'var(--afa-space-1)', marginBottom: 'var(--afa-space-1)' }}>
                {weekdayInitials(locale).map((d, i) => (
                  <div key={i} style={{ textAlign: 'center', fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--afa-text-muted)', padding: 'var(--afa-space-1) 0' }}>{d}</div>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 'var(--afa-space-1)' }}>
                {calendarCells.map((day, i) => {
                  if (!day) return <div key={i} />
                  const key = day.toDateString()
                  const dayBookings = bookingsByDate[key] || []
                  const isSelected = selectedDay === key
                  return (
                    <SharedButton
                      // bare-reason: calendar day cell: a square grid cell sized by the 7-column grid, holding the date and status dots; not a button shape any variant describes
                      variant="bare"
                      key={i}
                      onClick={() => dayBookings.length > 0 && setSelectedDay(isSelected ? null : key)}
                      style={{
                        aspectRatio: '1', borderRadius: 'var(--afa-radius-md)', border: isSelected ? '1px solid var(--afa-selected-border)' : '1px solid var(--afa-tint-08)',
                        background: isSelected ? 'var(--afa-selected-bg)' : dayBookings.length > 0 ? 'var(--afa-tint-04)' : 'transparent',
                        cursor: dayBookings.length > 0 ? 'pointer' : 'default',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'var(--afa-space-2px)', padding: 0,
                      }}
                    >
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-small)', color: dayBookings.length > 0 ? 'var(--afa-text-primary)' : 'var(--afa-text-muted)' }}>{day.getDate()}</span>
                      {dayBookings.length > 0 && (
                        <div style={{ display: 'flex', gap: 'var(--afa-space-2px)' }}>
                          {dayBookings.slice(0, 3).map((b) => (
                            <span key={b.id} style={{ width: '5px', height: '5px', borderRadius: '50%', background: CAL_STATUS_DOT[b.status] }} />
                          ))}
                        </div>
                      )}
                    </SharedButton>
                  )
                })}
              </div>

              {selectedDay && bookingsByDate[selectedDay] && (
                <div style={{ marginTop: 'var(--afa-space-4)', paddingTop: 'var(--afa-space-4)', borderTop: '1px solid var(--afa-tint-08)' }}>
                  {bookingsByDate[selectedDay].map((b) => (
                    <div key={b.id} style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', padding: 'var(--afa-space-1) 0' }}>
                      <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: CAL_STATUS_DOT[b.status], marginRight: 'var(--afa-space-6px)' }} />
                      {b.event?.title || v.untitledEvent} — {b.venue.name} · {formatINR(b.amount)} · <span style={{ color: 'var(--afa-text-secondary)' }}>{statusLabel(b.status, v)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {/* BUG-2612-043 - Upcoming (event date >= today, not cancelled) then Past. */}
          {([['upcoming', v.upcoming, upcoming], ['past', v.past, past]] as const).map(([key, heading, list]) => list.length > 0 && (
            <div key={key} data-afa-section-wrap={key} style={{ marginBottom: 'var(--afa-space-32px)' }}>
              <h2 data-afa-section={key} style={{ fontFamily: 'var(--font-ui)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 500, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>
                {heading}
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
                {list.map((b) => {
                  const tone = STATUS_TONE[b.status] || 'gold'
                  return (
                    <Card key={b.id} data-afa-booking-row={b.id} style={{ padding: 'var(--afa-space-4) var(--afa-space-5)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--afa-space-10px)' }}>
                      <div>
                        <p style={{ fontWeight: 600, fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', margin: 0 }}>{b.event?.title || v.untitledEvent}</p>
                        <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginTop: 'var(--afa-space-2px)' }}>{b.venue.name} · {b.organiser.orgName} · {formatINR(b.amount)}</p>
                        {/* BUG-2608-091 - the booking's date (and end date if multi-day), same format as the Pending cards, so two past bookings of the same venue, organiser and amount can be told apart. */}
                        <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginTop: 'var(--afa-space-2px)', marginBottom: 0 }}>
                          <Icon name="calendar" size={14} style={INLINE_ICON_STYLE} /> {formatDate(b.fromDate, 'medium', locale)}
                          {b.fromDate !== b.toDate && ` – ${formatDate(b.toDate, 'medium', locale)}`}
                        </p>
                      </div>
                      <StatusPill tone={tone}>{statusLabel(b.status, v)}</StatusPill>
                      {b.status === 'CONFIRMED' && (
                        <MessageButton contextType="VENUE_BOOKING" contextId={b.id} label={v.messageOrganiser} />
                      )}
                    </Card>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </main>
      </DashboardShell>
    </>
  )
}
