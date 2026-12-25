'use client'

import { CHECKIN_NOT_OPEN, checkinPeopleLine } from '@/lib/checkin-window'
import { admitLine, collectForAllLine, doorBannerStyle, doorPaymentLine, type DoorPayment } from '@/lib/door-banner'
import { formatDate } from '@/lib/format-date'
import { canExtendDoorRelease, doorReleaseAt, istClock, DOOR_RELEASED_FULL } from '@/lib/door-release'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, use, useCallback } from 'react'
import SiteNav from '@/components/SiteNav'
import BackLink from '@/components/BackLink'
import BrandLoader from '@/components/BrandLoader'
import Button from '@/components/ui/Button'
import { PageTitle } from '@/components/dashboard/PageTitle'
import { Icon, INLINE_ICON_STYLE } from '@/components/Icon'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { guardSignIn } from '@/lib/sign-in-guard'

type ScanResult = {
  ok: boolean
  reason?: string
  message?: string
  attendeeName?: string
  seats?: Record<string, number>
  checkedInAt?: string
  // B3 FIX-1 - buyer QR: the booking's accepted guests and their state.
  guests?: { id: string; name: string; checkedInAt: string | null }[]
  // B7 - "Admit N" and what to collect at the door (src/lib/door-banner.ts).
  admit?: number
  payment?: DoorPayment
  // B7 FIX-1 - reason PAYMENT_DUE: the full booking amount and its seats.
  amount?: number
  seatCount?: number
  // Batch 3 item 2 - a released pay-at-door ticket ("Released at 18:30. Seats left: N").
  released?: { at: string; seatsLeft: number }
}

// B7 FIX-1 (Hitesh, 23 Dec) - pay at the door: the first person in pays for
// all seats. Which check-in to repeat with entryPaid: true on "Paid, let in".
type PaymentDue = { amount: number; seats: number; name?: string; released?: { at: string; seatsLeft: number }; target: { kind: 'code'; code: string } | { kind: 'row'; code: string } | { kind: 'guest'; id: string } }

/** "18:05" in IST, like the server's door messages. */
function doorClock(at: string) {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date(at))
}

type Attendee = {
  bookingId: string
  ticketCode: string | null
  name: string
  seats: Record<string, number>
  // Display-only, deterministic-not-real seat label for NUMBERED bookings
  // (see attendees API comment) - null for GA bookings, which have no
  // per-seat labels at all.
  seatLabel: string | null
  checkedInAt: string | null
  // D1 - attendance and the amount the guest pays at the door.
  attendance?: 'RESERVED' | 'ATTENDED' | 'NO_SHOW'
  // Batch 4 A2 item 3 - unpaid door seats released 30 min before the start.
  released?: boolean
  amountDueAtEntry?: number
  // Companion Tagging Phase 2 (step 6) - ACCEPTED companions only,
  // each individually checkable at the door.
  companions: { id: string; name: string; seatLabel: string | null; checkedInAt: string | null }[]
}

function seatsSummary(seats?: Record<string, number>) {
  if (!seats) return ''
  return Object.entries(seats)
    .filter(([, n]) => n > 0)
    .map(([section, n]) => `${n} × ${section}`)
    .join(', ')
}

// GEN-2610-007 - the scan result's detail line in the UI language, by the
// API's reason code; an unknown reason keeps the server's message.
function resultMessage(r: ScanResult, c: Dictionary['organiserDashboard']['checkin']) {
  switch (r.reason) {
    case 'EMPTY': return c.reasonEmpty
    case 'NOT_FOUND': return c.reasonNotFound
    case 'WRONG_EVENT': return c.reasonWrongEvent
    case 'NOT_CONFIRMED': {
      const m = r.message?.match(/status is (\S+),/)
      return m ? c.reasonNotConfirmed.replace('{status}', m[1]) : r.message
    }
    // GEN-2612-022 - a UPI ticket the organiser hasn't confirmed yet: the
    // server's reason ("Confirm the UPI payment in Sales...") is shown as is.
    case 'UPI_NOT_CONFIRMED': return r.message
    // B3 C3 - "Already checked in at 18:05." (the server adds the time).
    case 'ALREADY_CHECKED_IN': return r.message
    case 'ERROR': return c.reasonError
    // B7 item 6 - the plain "opens on the day" line is the banner title; no second line.
    case CHECKIN_NOT_OPEN: return undefined
    // Batch 3 item 2 - released pay-at-door ticket and not enough seats left.
    case DOOR_RELEASED_FULL:
      return r.released ? c.reasonReleasedFull.replace('{time}', doorClock(r.released.at)).replace('{n}', String(r.released.seatsLeft)) : r.message
    default: return r.message
  }
}

export default function CheckInPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: eventId } = use(params)
  const { data: session, status } = useSession()
  const router = useRouter()
  const { t: tr, locale } = useLocale()
  const c = tr.organiserDashboard.checkin

  const [eventTitle, setEventTitle] = useState('')
  // Batch 3 item 2 - pay at the door: when unpaid seats are released, and the
  // organiser's one "Wait 15 more minutes".
  const [doorInfo, setDoorInfo] = useState<{ paymentMode?: string | null; date: string; startTime: string; doorReleaseExtraMin?: number | null } | null>(null)
  const [waitMoreBusy, setWaitMoreBusy] = useState(false)
  const [waitMoreError, setWaitMoreError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  // BUG-2612-011 - total/checkedIn are tickets; people/checkedInPeople what the header shows.
  const [counts, setCounts] = useState<{ total: number; checkedIn: number; people?: number; checkedInPeople?: number; checkInOpen?: boolean; eventDate?: string } | null>(null)

  const [manualCode, setManualCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [lastResult, setLastResult] = useState<ScanResult | null>(null)

  const [cameraOn, setCameraOn] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const scannerRef = useRef<any>(null)
  const scanningRef = useRef(false) // guards against double-fires while a request is in flight
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [listOpen, setListOpen] = useState(false)
  const [attendees, setAttendees] = useState<Attendee[] | null>(null)
  // D1 - Reserved / Attended / No-show counts and the no-show window.
  const [attendanceMeta, setAttendanceMeta] = useState<{ reserved: number; attended: number; noShow: number; released: number; canMarkNoShow: boolean } | null>(null)
  const [rowBusy, setRowBusy] = useState<string | null>(null)
  const [listFilter, setListFilter] = useState<'all' | 'checked_in' | 'pending'>('all')
  const [checkingInCompanion, setCheckingInCompanion] = useState<string | null>(null)
  const [paymentDue, setPaymentDue] = useState<PaymentDue | null>(null)
  // B7 FIX-1 - while "Collect for all seats" is open, the camera (still
  // seeing the same QR) must not fire new scans behind it.
  const paymentDueRef = useRef(false)
  useEffect(() => { paymentDueRef.current = !!paymentDue }, [paymentDue])

  useEffect(() => {
    if (status === 'unauthenticated') guardSignIn(router)
  }, [status, router])

  useEffect(() => {
    return () => { if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current) }
  }, [])

  const refreshCounts = useCallback(async () => {
    try {
      const res = await fetch(`/api/events/${eventId}/checkin`)
      if (res.ok) setCounts(await res.json())
    } catch {
      // non-critical - the counter just won't update this round
    }
  }, [eventId])

  const refreshAttendees = useCallback(async () => {
    try {
      const res = await fetch(`/api/events/${eventId}/attendees`)
      if (res.ok) {
        const data = await res.json()
        setAttendees(data.attendees)
        setAttendanceMeta({
          reserved: data.reserved ?? 0,
          attended: data.attended ?? 0,
          noShow: data.noShow ?? 0,
          released: data.released ?? 0,
          canMarkNoShow: data.canMarkNoShow === true,
        })
      }
    } catch {
      // non-critical - list just won't refresh this round
    }
  }, [eventId])

  // D1 - guest-list row actions: Check in (= Attended) and Mark no-show.
  const rowAction = useCallback(async (bookingId: string, action: 'checkin' | 'no-show', entryPaid = false) => {
    setRowBusy(bookingId)
    try {
      const res = await fetch(`/api/events/${eventId}/${action === 'checkin' ? 'checkin' : 'no-show'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'checkin' ? { code: bookingId, ...(entryPaid ? { entryPaid: true } : {}) } : { bookingId }),
      })
      const data = await res.json().catch(() => null)
      if (data?.reason === 'PAYMENT_DUE') {
        setPaymentDue({ amount: data.amount, seats: data.seatCount, name: data.attendeeName, released: data.released, target: { kind: 'row', code: bookingId } })
      } else if (data?.reason === DOOR_RELEASED_FULL) {
        setLastResult(data)
      }
    } catch {
      // the refreshed list below shows the real state either way
    } finally {
      setRowBusy(null)
      refreshAttendees()
      refreshCounts()
    }
  }, [eventId, refreshAttendees, refreshCounts])

  const checkInCompanion = useCallback(async (companionTagId: string, entryPaid = false) => {
    setCheckingInCompanion(companionTagId)
    try {
      const res = await fetch(`/api/events/${eventId}/checkin/companion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companionTagId, ...(entryPaid ? { entryPaid: true } : {}) }),
      })
      if (res.ok && typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(120)
      // B3 FIX-1 - a guest checked in from the buyer scan result: show it there.
      const data = await res.json().catch(() => null)
      // B7 item 6 - before the show day the button says so instead of doing nothing.
      if (data?.reason === CHECKIN_NOT_OPEN) {
        if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
        setLastResult({ ok: false, reason: CHECKIN_NOT_OPEN, message: data.message })
        dismissTimerRef.current = setTimeout(() => setLastResult(null), 4000)
        return
      }
      if (data?.reason === 'PAYMENT_DUE') {
        setPaymentDue({ amount: data.amount, seats: data.seatCount, name: data.attendeeName, released: data.released, target: { kind: 'guest', id: companionTagId } })
        return
      }
      if (data?.reason === DOOR_RELEASED_FULL) {
        setLastResult(data)
        return
      }
      const at: string | null = data?.checkedInAt ?? null
      if (at) {
        setLastResult((r) => (r?.guests ? { ...r, guests: r.guests.map((g) => (g.id === companionTagId ? { ...g, checkedInAt: at } : g)) } : r))
      }
      refreshCounts()
      await refreshAttendees()
    } finally {
      setCheckingInCompanion(null)
    }
  }, [eventId, refreshAttendees, refreshCounts])

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(`/api/events/${eventId}/owner`)
        if (!res.ok) {
          throw new Error(res.status === 403 ? c.noAccess : c.notFound)
        }
        const data = await res.json()
        setEventTitle(data.title)
        if (data.date && data.startTime) setDoorInfo({ paymentMode: data.paymentMode, date: data.date, startTime: data.startTime, doorReleaseExtraMin: data.doorReleaseExtraMin })
        await refreshCounts()
      } catch (err: any) {
        setLoadError(err.message)
      } finally {
        setLoading(false)
      }
    }
    if (session?.user) load()
  }, [session, eventId, refreshCounts, c])

  const submitCode = useCallback(async (code: string, entryPaid = false) => {
    if (!code.trim() || (!entryPaid && (scanningRef.current || paymentDueRef.current))) return
    scanningRef.current = true
    setSubmitting(true)
    try {
      const res = await fetch(`/api/events/${eventId}/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), ...(entryPaid ? { entryPaid: true } : {}) }),
      })
      const data: ScanResult = await res.json()
      if (data.reason === 'PAYMENT_DUE') {
        // Nobody is in yet: ask the door to collect for all seats first.
        if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
        setLastResult(null)
        setPaymentDue({ amount: data.amount ?? 0, seats: data.seatCount ?? 1, name: data.attendeeName, released: data.released, target: { kind: 'code', code: code.trim() } })
        return
      }
      setLastResult(data)
      // Haptic feedback so a scan register is felt without having to look
      // away from lining the QR up with the camera.
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(data.ok ? 120 : [80, 60, 80])
      }
      // The result is shown as a fixed overlay (not inline in the page
      // flow) specifically so it's never dependent on scroll position -
      // an inline card was missed entirely while the camera view filled
      // the screen. Auto-dismiss after a few seconds so it doesn't sit
      // there blocking the next scan.
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
      // B3 FIX-1 - with guests listed the banner stays until tapped, so door
      // staff can check in a group arriving together.
      if (!data.guests?.length) dismissTimerRef.current = setTimeout(() => setLastResult(null), 4000)
      if (data.ok) {
        setManualCode('')
        refreshCounts()
        if (listOpen) refreshAttendees()
      }
    } catch {
      setLastResult({ ok: false, message: c.networkError })
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
      dismissTimerRef.current = setTimeout(() => setLastResult(null), 4000)
    } finally {
      setSubmitting(false)
      // Small cooldown so the camera loop doesn't instantly re-fire on the
      // same still-visible QR code before the person walks off.
      setTimeout(() => { scanningRef.current = false }, 1500)
    }
  }, [eventId, refreshCounts, listOpen, refreshAttendees, c])

  useEffect(() => {
    if (!cameraOn) return
    let cancelled = false

    import('html5-qrcode').then(({ Html5Qrcode }) => {
      if (cancelled) return
      const scanner = new Html5Qrcode('checkin-camera')
      scannerRef.current = scanner
      scanner
        .start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 260, height: 260 } },
          (decodedText: string) => submitCode(decodedText),
          () => { /* per-frame no-QR-found noise, ignore */ }
        )
        .catch((err: any) => {
          setCameraError(c.cameraError)
          setCameraOn(false)
          console.error('Camera start failed:', err)
        })
    })

    return () => {
      cancelled = true
      const scanner = scannerRef.current
      if (scanner) {
        scanner.stop().then(() => scanner.clear()).catch(() => {})
        scannerRef.current = null
      }
    }
  }, [cameraOn, submitCode])

  if (status === 'loading' || loading) return (<><SiteNav /><BrandLoader label={tr.dashboardChrome.loading} /></>)
  if (!session) return <SiteNav />
  if (loadError) return (<><SiteNav /><div style={{ padding: 'var(--afa-space-32px)', color: 'var(--afa-error-bright)' }}>{loadError}</div></>)

  return (
    <>
      <SiteNav />

      {/* Fixed overlay, not inline in page flow - guarantees visibility
          regardless of scroll position while the camera view fills the
          screen. This replaced an inline card that was easy to miss. */}
      {paymentDue && (
        <div
          role="alertdialog"
          aria-modal="true"
          data-afa-door-payment-due
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, zIndex: 1001,
            padding: 'var(--afa-space-18px) var(--afa-space-5)', paddingTop: 'calc(var(--afa-space-18px) + env(safe-area-inset-top, 0px))',
            // Batch 1 item 2 - the amber wash is 8% opaque: on its own the header
            // and page showed through the text, and --afa-ink (near-black) text
            // sat on the dark page. Layer the wash over a solid surface, light text.
            background: 'linear-gradient(var(--afa-amber-wash), var(--afa-amber-wash)), var(--afa-surface-raised)', color: 'var(--afa-text-primary)', borderBottom: '2px solid var(--afa-amber-border)', boxShadow: '0 4px 16px var(--afa-shadow)',
          }}
        >
          <p data-afa-door-collect style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 700, marginBottom: 'var(--afa-space-1)' }}>
            {collectForAllLine(paymentDue.amount, paymentDue.seats, c)}
          </p>
          {paymentDue.released && (
            <p data-afa-door-released style={{ fontSize: 'var(--afa-text-body-lg)', fontWeight: 700, marginBottom: 'var(--afa-space-1)' }}>
              {c.releasedLine.replace('{time}', doorClock(paymentDue.released.at)).replace('{n}', String(paymentDue.released.seatsLeft))}
            </p>
          )}
          {paymentDue.name && <p style={{ fontSize: 'var(--afa-text-body-lg)', marginBottom: 'var(--afa-space-1)' }}>{paymentDue.name}</p>}
          <p style={{ fontSize: 'var(--afa-text-ui)', marginBottom: 'var(--afa-space-3)' }}>{c.firstInPaysAll}</p>
          <div style={{ display: 'flex', gap: 'var(--afa-space-2)' }}>
            <Button
              variant="solid"
              size="md"
              data-afa-door-paid
              onClick={() => {
                const t = paymentDue.target
                setPaymentDue(null)
                if (t.kind === 'code') submitCode(t.code, true)
                else if (t.kind === 'row') rowAction(t.code, 'checkin', true)
                else checkInCompanion(t.id, true)
              }}
              style={{ minHeight: 44, fontWeight: 700 }}
            >
              {c.paidLetIn}
            </Button>
            <Button variant="outline-neutral" size="md" data-afa-door-not-paid onClick={() => setPaymentDue(null)} style={{ minHeight: 44 }}>
              {c.notPaid}
            </Button>
          </div>
        </div>
      )}

      {lastResult && (
        <div
          role="status"
          data-afa-checkin-result={lastResult.ok ? 'ok' : lastResult.reason}
          onClick={() => setLastResult(null)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, zIndex: 1000,
            padding: 'var(--afa-space-18px) var(--afa-space-5)', paddingTop: 'calc(var(--afa-space-18px) + env(safe-area-inset-top, 0px))',
            // B7 item 1 - white text on every coloured banner (AA, scripts/door-banner.test.ts).
            ...doorBannerStyle(lastResult.ok), boxShadow: '0 4px 16px var(--afa-shadow)',
            cursor: 'pointer',
          }}
        >
          {lastResult.ok && admitLine(lastResult.admit, c) && (
            <p data-afa-checkin-admit style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-page-title-lg)', fontWeight: 700, lineHeight: 1.1, marginBottom: 'var(--afa-space-1)' }}>{admitLine(lastResult.admit, c)}</p>
          )}
          {lastResult.ok && lastResult.attendeeName && (
            <p data-afa-checkin-name style={{ fontSize: 'var(--afa-text-title)', fontWeight: 700, marginBottom: 'var(--afa-space-1)' }}>{lastResult.attendeeName}</p>
          )}
          {lastResult.ok && doorPaymentLine(lastResult.payment ?? null, c) && (
            <p data-afa-checkin-payment={lastResult.payment?.kind} style={{ fontSize: 'var(--afa-text-body-lg)', fontWeight: 700, marginBottom: 'var(--afa-space-1)' }}>{doorPaymentLine(lastResult.payment ?? null, c)}</p>
          )}
          <p style={{ fontSize: lastResult.ok ? 'var(--afa-text-body)' : 'var(--afa-text-lead)', fontWeight: 700, marginBottom: 'var(--afa-space-1)' }}>
            {lastResult.ok ? c.checkedIn : lastResult.reason === CHECKIN_NOT_OPEN ? <span data-afa-checkin-not-open-result>{c.reasonCheckinNotOpen}</span> : lastResult.reason === 'ALREADY_CHECKED_IN' ? <><Icon name="alert" size={14} style={INLINE_ICON_STYLE} /> {c.alreadyCheckedIn}</> : c.notValid}
          </p>
          {!lastResult.ok && lastResult.attendeeName && (
            <p style={{ fontSize: 'var(--afa-text-body-lg)', marginBottom: 'var(--afa-space-2px)' }}>{lastResult.attendeeName}</p>
          )}
          {lastResult.seats && seatsSummary(lastResult.seats) && (
            <p style={{ fontSize: 'var(--afa-text-ui)', opacity: 0.85, marginBottom: 'var(--afa-space-2px)' }}>{seatsSummary(lastResult.seats)}</p>
          )}
          {resultMessage(lastResult, c) && (
            <p style={{ fontSize: 'var(--afa-text-ui)', opacity: 0.85 }}>{resultMessage(lastResult, c)}</p>
          )}
          {lastResult.guests && lastResult.guests.length > 0 && lastResult.reason !== 'CANCELLED' && (
            <div data-afa-checkin-guests style={{ marginTop: 'var(--afa-space-2)', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-1)' }}>
              {lastResult.guests.map((g) => (
                <div key={g.id} data-afa-checkin-guest={g.checkedInAt ? 'in' : 'expected'} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--afa-space-2)', fontSize: 'var(--afa-text-ui)' }}>
                  <span>
                    {g.checkedInAt
                      ? c.guestInAt.replace('{name}', g.name).replace('{time}', doorClock(g.checkedInAt))
                      : c.guestNotIn.replace('{name}', g.name)}
                  </span>
                  {!g.checkedInAt && (
                    <Button
                      variant="solid"
                      size="md"
                      fullWidth={false}
                      data-afa-checkin-guest-button
                      onClick={(e) => { e.stopPropagation(); checkInCompanion(g.id) }}
                      disabled={checkingInCompanion === g.id}
                      // B7 item 1 - a real button on the coloured banner: white fill, dark text.
                      style={{ background: 'var(--afa-white)', color: 'var(--afa-forest)', fontWeight: 700, minHeight: 44, opacity: checkingInCompanion === g.id ? 0.6 : 1 }}
                    >
                      {checkingInCompanion === g.id ? c.checkingIn : c.checkInCompanion}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          <p style={{ fontSize: 'var(--afa-text-micro)', opacity: 0.7, marginTop: 'var(--afa-space-6px)' }}>{c.tapToDismiss}</p>
        </div>
      )}

      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '560px', margin: '0 auto', padding: 'var(--afa-space-32px) var(--afa-space-5) var(--afa-space-64px)' }}>
          <BackLink href={`/dashboard/organiser/events/${eventId}`} label={c.backToEvent} />

          <PageTitle style={{ marginTop: 'var(--afa-space-14px)', marginBottom: 'var(--afa-space-1)' }}>
            {c.title}
          </PageTitle>
          <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-1)' }}>{eventTitle}</p>
          {counts && (
            <p data-afa-checkin-count style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-sage-bright)', marginBottom: 'var(--afa-space-6)' }}>
              {counts.people !== undefined
                ? checkinPeopleLine(c, { checkedInPeople: counts.checkedInPeople ?? 0, people: counts.people, tickets: counts.total })
                : c.countCheckedIn.replace('{n}', String(counts.checkedIn)).replace('{total}', String(counts.total))}
            </p>
          )}

          {/* Batch 3 item 2 - pay at the door: release time and "Wait 15 more minutes". */}
          {doorInfo?.paymentMode === 'PAY_AT_ENTRY' && (
            <div data-afa-door-release style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--afa-space-2)', marginBottom: 'var(--afa-space-5)' }}>
              <p data-afa-door-release-at style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', margin: 0 }}>
                {c.releaseAtLine.replace('{time}', istClock(doorReleaseAt(doorInfo)))}
              </p>
              {canExtendDoorRelease(doorInfo) && (
                <Button
                  variant="outline-neutral"
                  size="sm"
                  data-afa-door-wait-more
                  disabled={waitMoreBusy}
                  onClick={async () => {
                    setWaitMoreBusy(true)
                    setWaitMoreError(false)
                    try {
                      const res = await fetch(`/api/events/${eventId}/door-release`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'extend' }) })
                      const data = await res.json().catch(() => null)
                      if (res.ok && data?.doorReleaseExtraMin) setDoorInfo((d) => (d ? { ...d, doorReleaseExtraMin: data.doorReleaseExtraMin } : d))
                      else setWaitMoreError(true)
                    } catch {
                      setWaitMoreError(true)
                    } finally {
                      setWaitMoreBusy(false)
                    }
                  }}
                  style={{ minHeight: 44 }}
                >
                  {c.waitMore}
                </Button>
              )}
              {waitMoreError && <p role="alert" data-afa-door-wait-more-error style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', margin: 0, width: '100%' }}>{c.waitMoreFailed}</p>}
            </div>
          )}

          {/* B6 item 9 - before the show day: say when the door opens, no scanner. */}
          {counts?.checkInOpen === false ? (
            <p role="status" data-afa-checkin-not-open style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)', fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>
              {c.checkinOpensOn.replace('{date}', counts.eventDate ? formatDate(counts.eventDate, 'withWeekday', locale) : '')}
            </p>
          ) : (
          <>
          <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
            {!cameraOn ? (
              <Button variant="primary" size="lg" fullWidth={true} onClick={() => { setCameraError(''); setCameraOn(true) }}>
                <Icon name="camera" size={18} style={INLINE_ICON_STYLE} /> {c.startCamera}
              </Button>
            ) : (
              <>
                <div id="checkin-camera" style={{ width: '100%', borderRadius: 'var(--afa-radius-md)', overflow: 'hidden' }} />
                <Button
                  variant="outline-neutral"
                  size="md"
                  onClick={() => setCameraOn(false)}
                  style={{ marginTop: 'var(--afa-space-3)' }}
                >
                  {c.stopCamera}
                </Button>
              </>
            )}
            {cameraError && (
              <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-error-bright)', marginTop: 'var(--afa-space-10px)' }}>{cameraError}</p>
            )}
          </div>

          <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
            <label style={{ display: 'block', fontSize: 'var(--afa-text-ui)', fontWeight: 600, marginBottom: 'var(--afa-space-2)', color: 'var(--afa-text-primary)' }}>
              {c.manualEntry} <span style={{ fontWeight: 400, opacity: 0.6 }}>{c.manualEntryHint}</span>
            </label>
            <div style={{ display: 'flex', gap: 'var(--afa-space-10px)' }}>
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') submitCode(manualCode) }}
                placeholder={c.manualPlaceholder}
                style={{
                  flex: 1, padding: 'var(--afa-space-10px) var(--afa-space-3)', borderRadius: 'var(--afa-radius-sm)', border: '1px solid var(--afa-border-resting)',
                  background: 'var(--afa-surface-raised)', fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)',
                }}
              />
              <Button
                variant="solid"
                size="lg"
                fullWidth={false}
                onClick={() => submitCode(manualCode)}
                disabled={submitting || !manualCode.trim()}
              >
                {c.checkInButton}
              </Button>
            </div>
          </div>
          </>
          )}

          <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
            <Button
              // bare-reason: full-width card header (title left, Show/Hide right, body type) toggling the list below; disclosure is the compact small-type toggle, menu-row a list item
              variant="bare"
              onClick={() => {
                const next = !listOpen
                setListOpen(next)
                if (next && !attendees) refreshAttendees()
              }}
              style={{
                width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)',
                padding: 0,
              }}
            >
              <span>{c.attendeeList}</span>
              <span style={{ fontSize: 'var(--afa-text-ui)', opacity: 0.6 }}>{listOpen ? c.hide : c.show}</span>
            </Button>

            {listOpen && (
              <div style={{ marginTop: 'var(--afa-space-4)' }}>
                <div style={{ display: 'flex', gap: 'var(--afa-space-2)', marginBottom: 'var(--afa-space-14px)' }}>
                  {(['all', 'checked_in', 'pending'] as const).map((f) => (
                    <Button
                      key={f}
                      variant="toggle-box"
                      size="md"
                      fullWidth={false}
                      selected={listFilter === f}
                      onClick={() => setListFilter(f)}
                      style={{ flex: 1 }}
                    >
                      {f === 'all' ? c.filterAll : f === 'checked_in' ? c.filterCheckedIn : c.filterPending}
                    </Button>
                  ))}
                </div>

                {attendanceMeta && (
                  <p data-afa-attendance-counts style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-3)' }}>
                    {c.attendancePeopleLabel}: {tr.payAtEntry.reserved} {attendanceMeta.reserved} · {tr.payAtEntry.attended} {attendanceMeta.attended} · {tr.payAtEntry.noShow} {attendanceMeta.noShow} · {tr.payAtEntry.released} {attendanceMeta.released}
                  </p>
                )}
                {attendees === null ? (
                  <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6 }}>{tr.dashboardChrome.loading}</p>
                ) : (
                  (() => {
                    const filtered = attendees.filter((a) =>
                      listFilter === 'all' ? true : listFilter === 'checked_in' ? !!a.checkedInAt : !a.checkedInAt
                    )
                    if (filtered.length === 0) {
                      return <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6 }}>{c.emptyList}</p>
                    }
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
                        {filtered.map((a) => (
                          <div key={a.bookingId}>
                            <div
                              data-afa-checkin-row={a.checkedInAt ? 'in' : 'pending'}
                              style={{
                                display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
                                padding: 'var(--afa-space-10px) var(--afa-space-3)', borderRadius: 'var(--afa-radius-md)',
                                // BUG-2612-011 - mint-tint is a LIGHT fill: on the dark theme the
                                // light row text vanished. Dark-theme success wash + sage border.
                                background: a.checkedInAt ? 'var(--afa-sage-tint)' : 'var(--afa-surface-raised)',
                                border: a.checkedInAt ? '1px solid var(--afa-sage-bright)' : '1px solid transparent',
                              }}
                            >
                              <div>
                                <p style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                                  {a.name}
                                  {a.seatLabel && <span style={{ fontWeight: 400, opacity: 0.6 }}> · {a.seatLabel}</span>}
                                </p>
                                {seatsSummary(a.seats) && (
                                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.6 }}>{seatsSummary(a.seats)}</p>
                                )}
                                {a.ticketCode && (
                                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.6, fontFamily: 'var(--font-mono)' }}>{a.ticketCode}</p>
                                )}
                                {(a.amountDueAtEntry ?? 0) > 0 && (
                                  <p data-afa-due-at-entry style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)' }}>
                                    {tr.payAtEntry.dueAtEntry.replace('{amount}', (a.amountDueAtEntry ?? 0).toLocaleString('en-IN'))}
                                  </p>
                                )}
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 'var(--afa-space-1)' }}>
                                <span data-afa-attendance={a.checkedInAt ? 'ATTENDED' : a.released ? 'RELEASED' : a.attendance || 'RESERVED'} style={{ fontSize: 'var(--afa-text-small)', fontWeight: 600, color: a.checkedInAt ? 'var(--afa-sage-bright)' : 'var(--afa-text-primary)', opacity: a.checkedInAt || a.attendance === 'NO_SHOW' ? 1 : 0.4 }}>
                                  {a.checkedInAt ? c.in : a.released ? tr.payAtEntry.released : a.attendance === 'NO_SHOW' ? tr.payAtEntry.noShow : c.pending}
                                </span>
                                {!a.checkedInAt && (
                                  <Button variant="secondary" size="sm" fullWidth={false} disabled={rowBusy === a.bookingId} onClick={() => rowAction(a.bookingId, 'checkin')} data-afa-row-checkin>
                                    {tr.payAtEntry.checkIn}
                                  </Button>
                                )}
                                {!a.checkedInAt && a.attendance !== 'NO_SHOW' && attendanceMeta?.canMarkNoShow && (
                                  <Button variant="outline-neutral" size="sm" fullWidth={false} disabled={rowBusy === a.bookingId} onClick={() => rowAction(a.bookingId, 'no-show')} data-afa-row-no-show>
                                    {tr.payAtEntry.markNoShow}
                                  </Button>
                                )}
                              </div>
                            </div>
                            {/* Companion Tagging Phase 2 (step 6) - accepted
                                companions get their own check-in row, indented
                                under the booking they're tagged on. */}
                            {a.companions.length > 0 && (
                              <div style={{ marginLeft: 'var(--afa-space-18px)', marginTop: 'var(--afa-space-1)', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-1)' }}>
                                {a.companions.map((comp) => (
                                  <div
                                    key={comp.id}
                                    style={{
                                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                      padding: 'var(--afa-space-2) var(--afa-space-3)', borderRadius: 'var(--afa-radius-md)', fontSize: 'var(--afa-text-ui)',
                                      background: comp.checkedInAt ? 'var(--afa-sage-tint)' : 'transparent',
                                      border: comp.checkedInAt ? '1px solid var(--afa-sage-bright)' : '1px dashed var(--afa-border-resting)',
                                    }}
                                  >
                                    <span style={{ color: 'var(--afa-text-primary)' }}>
                                      <Icon name="users" size={14} style={INLINE_ICON_STYLE} /> {comp.name}
                                      {comp.seatLabel && <span style={{ opacity: 0.6 }}> · {comp.seatLabel}</span>}
                                    </span>
                                    {comp.checkedInAt ? (
                                      <span style={{ fontWeight: 600, color: 'var(--afa-sage-bright)' }}>{c.in}</span>
                                    ) : (
                                      <Button
                                        variant="primary"
                                        size="sm"
                                        fullWidth={false}
                                        onClick={() => checkInCompanion(comp.id)}
                                        disabled={checkingInCompanion === comp.id}
                                        style={{ opacity: checkingInCompanion === comp.id ? 0.6 : 1 }}
                                      >
                                        {checkingInCompanion === comp.id ? c.checkingIn : c.checkInCompanion}
                                      </Button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )
                  })()
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </>
  )
}
