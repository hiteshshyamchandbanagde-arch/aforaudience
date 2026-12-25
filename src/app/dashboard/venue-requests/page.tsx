'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import SiteNav from '@/components/SiteNav'
import { useToast } from '@/components/Toast'
import { currentPathForVerify, errorWithVerifyAction } from '@/lib/phone-gate'
import BrandLoader from '@/components/BrandLoader'
import DashboardShell from '@/components/DashboardShell'
import DirectPayBookings from '@/components/dashboard/DirectPayBookings'
import { venueAcceptToastKey, fillAwaitingPaymentToast, showRequestsEmpty } from '@/lib/direct-pay-honesty'
import { PageHead, Card, StatusPill, Button, EmptyState, IconTag, IconCheck, ErrorBanner, type StatusPillTone } from '@/components/dashboard/VenuePortalUI'
import SharedButton from '@/components/ui/Button'
import { formatDate } from '@/lib/format-date'
import { useConfirm } from '@/components/ConfirmDialog'
import { localisedConfirm } from '@/lib/confirm-action-copy'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { refreshBadgeCounts } from '@/lib/badge-refresh'
import { formatINR } from '@/lib/money-display'
import { formatHours } from '@/lib/venue-billing'
import { splitFinished, splitNeedsResponse } from '@/lib/venue-pending-card'
import { guardSignIn } from '@/lib/sign-in-guard'

interface Offer {
  id: string
  proposedBy: 'ORGANISER' | 'VENUE_OWNER'
  amount: number
  comment: string | null
  createdAt: string
}

interface RequestItem {
  id: string
  requestedDate: string
  durationHours: number
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED'
  venue: { id: string; name: string; city: string }
  event: { id: string; title: string; date: string } | null
  organiser: { orgName: string; user: { name: string; email: string } }
  offers: Offer[]
}

// GEN-2610-007 - the pill's label in the UI language; the stored status stays English.
const STATUS_STYLE: Record<string, { tone: StatusPillTone; label: keyof Dictionary['organiserDashboard']['venueRequests'] }> = {
  PENDING: { tone: 'gold', label: 'statusPending' },
  ACCEPTED: { tone: 'sage', label: 'statusAccepted' },
  DECLINED: { tone: 'error', label: 'statusDeclined' },
  EXPIRED: { tone: 'muted', label: 'statusExpired' },
}

export default function VenueRequestsPage() {
  const { locale, t: tr } = useLocale()
  const v = tr.organiserDashboard.venueRequests
  const confirmAction = useConfirm()
  const { data: session, status } = useSession()
  const router = useRouter()
  const [requests, setRequests] = useState<RequestItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const { showToast } = useToast()
  const [counterInputs, setCounterInputs] = useState<Record<string, string>>({})
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({})
  const [actingOn, setActingOn] = useState<string | null>(null)
  // D2b - owner with no UPI ID: offer "Accept as cash only" after UPI_REQUIRED.
  const [cashOnlyFor, setCashOnlyFor] = useState<string | null>(null)
  // BUG-2612-026 - direct-pay cards per side, so "No booking requests yet"
  // only shows when there are no cards of any kind.
  const [directPayCounts, setDirectPayCounts] = useState<Record<string, number>>({})
  const directPayCount = Object.values(directPayCounts).reduce((a, n) => a + n, 0)

  const role = (session?.user as any)?.role as string | undefined
  const callerSide: 'ORGANISER' | 'VENUE_OWNER' | null =
    role === 'ORGANISER' ? 'ORGANISER' : role === 'VENUE_OWNER' ? 'VENUE_OWNER' : null

  useEffect(() => {
    if (status === 'unauthenticated') guardSignIn(router)
  }, [status, router])

  const load = async () => {
    try {
      const res = await fetch('/api/venue-booking-requests')
      if (!res.ok) throw new Error(v.loadFailed)
      setRequests(await res.json())
      // BUG-2609-073 - the sidebar/tab-bar badge follows this list: after
      // this user's own accept/counter/decline, and when the 20 s poll
      // picks up the other side's.
      refreshBadgeCounts()
    } catch (err: any) {
      setLoadError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    // Previously keyed off the whole `session` object, which next-auth
    // only replaces on its own unrelated schedule (window-focus revalidation,
    // internal polling) - not a reliable "something changed" signal. That
    // made this list mostly sit stale until one of those unrelated events
    // happened to fire (P0 grep, third instance). Fixed the same way as the
    // seat-map page: key off session?.user?.id (only changes on real
    // login/logout) plus an explicit poll, since this page is a read-only
    // list (no local edits to clobber) and genuinely benefits from refreshing
    // on a real timer, same pattern as the Revenue page.
    if (!session?.user) return
    load()
    if (pollRef.current) clearInterval(pollRef.current)
    pollRef.current = setInterval(load, 20000)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(session?.user as any)?.id])

  const act = async (reqId: string, action: 'accept' | 'decline' | 'counter', cashOnly = false) => {
    // BUG-2612-035 - accept / decline ask first, naming who asked and for which date.
    const target = requests.find((r) => r.id === reqId)
    if (target && action !== 'counter') {
      const lastAmount = target.offers[target.offers.length - 1]?.amount
      const ok = await confirmAction(localisedConfirm(
        action,
        action === 'accept' ? tr.common.confirmAcceptRequest : tr.common.confirmDeclineRequest,
        { name: callerSide === 'VENUE_OWNER' ? target.organiser.orgName : target.venue.name, date: formatDate(target.requestedDate, 'medium', locale) },
        action === 'decline' ? v.decline : cashOnly ? tr.venueDirectPay.acceptCashOnly : v.accept.replace('{amount}', formatINR(lastAmount ?? 0)),
      ))
      if (!ok) return
    }
    setActingOn(reqId)
    try {
      const res = await fetch(`/api/venue-booking-requests/${reqId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, amount: counterInputs[reqId], comment: commentInputs[reqId], ...(cashOnly ? { cashOnly: true } : {}) }),
      })
      const data = await res.json()
      if (!res.ok) {
        // D2b - accepting with payments off needs a UPI ID, or cash only.
        if (data.code === 'UPI_REQUIRED') {
          setCashOnlyFor(reqId)
          throw new Error(tr.venueDirectPay.upiRequired)
        }
        // BUG-2612-018 - a phone-gate 403 gets a "Verify now" action.
        throw errorWithVerifyAction(data.error || v.actionFailed, data, tr.addPhone.verifyNowAction, currentPathForVerify())
      }
      setCashOnlyFor(null)
      await load()
      setCommentInputs((prev) => ({ ...prev, [reqId]: '' }))
      // BUG-2612-021 - an owner accepting on the direct-pay path is waiting
      // for the organiser's money, not confirmed.
      const req = requests.find((r) => r.id === reqId)
      const ownerAccept = action === 'accept' && callerSide === 'VENUE_OWNER'
      const key = ownerAccept ? venueAcceptToastKey('CONFIRMED', cashOnly, data) : null
      showToast(
        key === 'awaitingPaymentToast'
          ? fillAwaitingPaymentToast(tr.venueDashboard.bookings.awaitingPaymentToast, req?.organiser.orgName ?? tr.venueDashboard.bookings.theOrganiser, req?.offers[req.offers.length - 1]?.amount ?? 0)
          : key === 'cashAcceptedToast'
            ? tr.venueDashboard.bookings.cashAcceptedToast
            : action === 'accept' ? v.accepted : action === 'decline' ? v.declined : v.countered,
        'success'
      )
    } catch (err: any) {
      showToast(err.message || v.actionFailed, 'error', err.toastAction)
    } finally {
      setActingOn(null)
    }
  }

  // BUG-2612-019 - one request card; the page renders the ones waiting on the caller first.
  const renderRequest = (r: RequestItem) => {
    const lastOffer = r.offers[r.offers.length - 1]
    const canRespond = r.status === 'PENDING' && callerSide && (!lastOffer || lastOffer.proposedBy !== callerSide)
    const roundsUsed = r.offers.length
    const statusStyle = STATUS_STYLE[r.status]

    return (
      <Card key={r.id} style={{ padding: '22px var(--afa-space-6)', marginBottom: 'var(--afa-space-4)' }}>{/* token-ok(spacing-literal): 22px used under 10 times, no exact token (GEN-2609-107) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--afa-space-1)', gap: 'var(--afa-space-10px)' }}>
          <div>
            {/* BUG-2612-024 - the page is "Venue bookings"; negotiation cards keep a small label. */}
            <p data-afa-flexible-rate-label style={{ fontSize: 'var(--afa-text-micro)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--afa-text-secondary)', margin: '0 0 var(--afa-space-1)' }}>
              {v.flexibleRateLabel}
            </p>
            <p style={{ fontSize: 'var(--afa-text-title)', fontWeight: 600, color: 'var(--afa-text-primary)', margin: 0 }}>
              {r.event?.title || v.untitledEvent}
            </p>
            <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', margin: 'var(--afa-space-2px) 0 0' }}>
              {r.venue.name}, {r.venue.city} · {formatDate(r.requestedDate, 'medium', locale)} · {v.hours.replace('{n}', formatHours(r.durationHours))}
              {callerSide === 'VENUE_OWNER' && <> · {r.organiser.orgName} ({r.organiser.user.email})</>}
            </p>
          </div>
          <StatusPill tone={statusStyle.tone}>{v[statusStyle.label]}</StatusPill>
        </div>

        {r.offers.length > 0 && (
          <div style={{ background: 'var(--afa-surface-inverse)', borderRadius: 'var(--afa-radius-md)', padding: 'var(--afa-space-10px) var(--afa-space-14px)', margin: 'var(--afa-space-4) 0' }}>
            {r.offers.map((o) => (
              <div key={o.id} style={{ padding: 'var(--afa-space-1) 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--afa-text-ui)' }}>
                  <span style={{ color: 'var(--afa-text-secondary)' }}>
                    {o.proposedBy === callerSide ? v.youProposed : o.proposedBy === 'ORGANISER' ? v.organiserProposed : v.venueProposed}
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--afa-amber)' }}>{formatINR(o.amount)}</span>
                </div>
                {o.comment && (
                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', fontStyle: 'italic', margin: 'var(--afa-space-2px) 0 0' }}>
                    "{o.comment}"
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {r.status === 'PENDING' && (
          <p style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-micro)', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--afa-text-muted)', margin: '0 0 var(--afa-space-14px)' }}>
            {v.round.replace('{n}', String(roundsUsed)).replace('{max}', '6')}
          </p>
        )}

        {r.status === 'PENDING' && canRespond && (
          <div>
            <div style={{ display: 'flex', gap: 'var(--afa-space-2)', marginBottom: 'var(--afa-space-2)' }}>
              <input
                type="number"
                placeholder={lastOffer ? v.counterPlaceholder.replace('{amount}', formatINR(lastOffer.amount)) : v.proposePlaceholder}
                value={counterInputs[r.id] || ''}
                onChange={(e) => setCounterInputs((prev) => ({ ...prev, [r.id]: e.target.value }))}
                min="1"
                max="10000000"
                className="avp-field"
                style={{ flex: 1, padding: 'var(--afa-space-10px) var(--afa-space-14px)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-tint-08)', background: 'var(--afa-surface-inverse)', color: 'var(--afa-text-primary)', fontSize: 'var(--afa-text-ui)', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ marginBottom: 'var(--afa-space-3)' }}>
              <input
                type="text"
                placeholder={v.notePlaceholder}
                value={commentInputs[r.id] || ''}
                onChange={(e) => setCommentInputs((prev) => ({ ...prev, [r.id]: e.target.value.slice(0, 300) }))}
                maxLength={300}
                className="avp-field"
                style={{ width: '100%', padding: 'var(--afa-space-10px) var(--afa-space-14px)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-tint-08)', background: 'var(--afa-surface-inverse)', color: 'var(--afa-text-primary)', fontSize: 'var(--afa-text-ui)', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
              {lastOffer && (
                <Button onClick={() => act(r.id, 'accept')} disabled={actingOn === r.id} style={{ padding: 'var(--afa-space-2) var(--afa-space-4)', fontSize: 'var(--afa-text-ui)', opacity: actingOn === r.id ? 0.6 : 1 }}>
                  <IconCheck /> {v.accept.replace('{amount}', formatINR(lastOffer.amount))}
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => act(r.id, 'counter')}
                disabled={actingOn === r.id || roundsUsed >= 6}
                style={{ padding: 'var(--afa-space-2) var(--afa-space-4)', fontSize: 'var(--afa-text-ui)', opacity: actingOn === r.id || roundsUsed >= 6 ? 0.5 : 1 }}
              >
                {lastOffer ? v.counter : v.sendQuote}
              </Button>
              <SharedButton
                variant="outline-error"
                size="lg"
                fullWidth={false}
                onClick={() => act(r.id, 'decline')}
                disabled={actingOn === r.id}
                style={{ padding: 'var(--afa-space-2) var(--afa-space-4)', fontSize: 'var(--afa-text-ui)' }}
              >
                {v.decline}
              </SharedButton>
              {cashOnlyFor === r.id && (
                <Button variant="outline" data-afa-accept-cash-only onClick={() => act(r.id, 'accept', true)} disabled={actingOn === r.id} style={{ padding: 'var(--afa-space-2) var(--afa-space-4)', fontSize: 'var(--afa-text-ui)' }}>
                  {tr.venueDirectPay.acceptCashOnly}
                </Button>
              )}
            </div>
          </div>
        )}

        {r.status === 'PENDING' && !canRespond && (
          <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', fontStyle: 'italic', margin: 0 }}>
            {v.waiting}
          </p>
        )}
      </Card>
    )
  }

  if (status === 'loading' || loading) return (<><SiteNav /><DashboardShell><BrandLoader label={tr.dashboardChrome.loading} /></DashboardShell></>)
  if (!session) return (<><SiteNav /><DashboardShell>{null}</DashboardShell></>)

  // BUG-2612-019 - action first: requests waiting on the caller go above everything else.
  const { needsResponse, rest } = splitNeedsResponse(requests, callerSide)
  // B6 item 6 - finished ones (accepted/declined/expired) under "Past".
  const { open, past } = splitFinished(rest)

  return (
    <>
      <SiteNav />
      <DashboardShell>
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-page)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '820px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6) var(--afa-space-80px)' }}>
          <div>
            <PageHead
              eyebrow={v.eyebrow}
              title={v.title}
              description={
                callerSide === 'VENUE_OWNER' ? v.venueOwnerSubtitle
                  : callerSide === 'ORGANISER' ? v.organiserSubtitle
                  : undefined
              }
            />
          </div>

          {loadError && (
            <ErrorBanner style={{ marginBottom: 'var(--afa-space-5)' }}>{loadError}</ErrorBanner>
          )}

          {needsResponse.length > 0 && (
            <div data-afa-section="needs-response">{needsResponse.map(renderRequest)}</div>
          )}

          {/* D2 - accepted deals waiting on direct payment / confirmation. */}
          {/* D2b - a multi-role user (session role not ORGANISER/VENUE_OWNER) still
              sees their bookings: render both sides; each hides itself when empty. */}
          {(callerSide ? [callerSide] : (['ORGANISER', 'VENUE_OWNER'] as const)).map((side) => (
            <DirectPayBookings
              key={`${side}-${requests.map((r) => r.status).join()}`}
              side={side}
              onCount={(n) => setDirectPayCounts((prev) => (prev[side] === n ? prev : { ...prev, [side]: n }))}
            />
          ))}

          {showRequestsEmpty(requests.length, directPayCount) ? (
            <EmptyState icon={<IconTag size={56} strokeWidth={1} />} caption={v.empty} />
          ) : (
            <>
              {open.map(renderRequest)}
              {past.length > 0 && (
                <div data-afa-section="past">
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', margin: 'var(--afa-space-6) 0 var(--afa-space-3)' }}>{v.pastHeading}</h2>
                  {past.map(renderRequest)}
                </div>
              )}
            </>
          )}
        </div>
      </main>
      </DashboardShell>
    </>
  )
}
