'use client'

// D3 (Hitesh, 8 Nov) - direct-payment performance fees / buy-ins for one
// side (artist gigs view or organiser lineup view). Same look as D2's
// DirectPayBookings: status chip, payee block (payee named, their UPI ID
// with copy, optional QR, amount, the "AforAudience does not collect"
// note) and the caller's action. Payer/payee come from the direction:
// PAID = organiser pays artist, BUY_IN = artist pays organiser. Design
// tokens only; AFA never shows its own UPI/QR.

import { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { Card, StatusPill, Button, type StatusPillTone } from '@/components/dashboard/VenuePortalUI'
import UtrField from '@/components/dashboard/UtrField'
import DirectPayPayeeProof from '@/components/dashboard/DirectPayPayeeProof'
import { useToast } from '@/components/Toast'
import { useConfirm } from '@/components/ConfirmDialog'
import { performanceCancelOutcomeBody, performancePopupOutcome } from '@/components/dashboard/performance-cancel-outcome'
import { formatDate } from '@/lib/format-date'
import { rowCancelledAutomatically } from '@/lib/event-cancellation'
import { formatINR } from '@/lib/money-display'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { directPayNoRefund, hasBookingStarted, payeeQrToShow, type CancelConfirmedOutcome, type DirectPayAction, type VenueBookingChip } from '@/lib/venue-direct-pay'
import { eventStartInstant } from '@/lib/refund-policy'
import { performanceChip, type PerformanceParty } from '@/lib/performance-direct-pay'
import { loadRazorpayCheckoutScript, openRazorpayCheckout } from '@/lib/razorpay-checkout'
import { buildRazorpayPrefill, prefillUserFromSession } from '@/lib/razorpay-prefill'
import { ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS, artistCancelOutcome, artistWithdrawRefundTerms } from '@/lib/artist-online-pay'
import { REFUND_CHANGED_REASON, dayKeyToDate, lastFullRefundLabel, payerGetsFullRefund, refundDueByDay, refundDueByLabel } from '@/lib/refund-rule'
import { ARTIST_PAYMENTS_ANCHOR } from '@/lib/approval-push'
import { artistMayPayDirect } from '@/lib/artist-payment-mode'
import { carryDayLabel } from '@/lib/buyin-carry'
import RefundPolicyLink from '@/components/RefundPolicyLink'

type Item = {
  id: string
  compensationType: string
  amount: number
  payer: PerformanceParty | null
  payee: PerformanceParty | null
  directPayStatus: string | null
  payerReference: string | null
  paidMarkedAt?: string | null
  expiresAt: string | null
  cancelledAt: string | null
  confirmedAt?: string | null
  directRefundStatus?: 'DUE' | 'AS_AGREED' | 'RECEIVED' | null
  cancelledBy?: 'ORGANISER' | 'VENUE_OWNER' | 'ARTIST' | null
  refundReceivedAt?: string | null
  event: { id: string; title: string; date: string; startTime?: string; status?: string | null; autoCancelledAt?: string | null }
  artistName: string
  orgName: string
  payeeBlock: { name: string; upiId: string | null; upiQrUrl: string | null }
  /** R4 / GEN-2612-025 - set only when the viewer (payer) may pay online (flag ON + payee connected). */
  payOnline?: { amountPaise: number; kind: 'BUY_IN' | 'PAID' } | null
  paidOnline?: boolean
  onlineRefundStatus?: string | null
  /** B5 - Event.artistPaymentMode for a Buy-in (null = as today). */
  artistPaymentMode?: 'ONLINE' | 'AT_VENUE' | 'EITHER' | null
  /** B8 - online buy-in carried from an earlier withdrawn slot (paise), when it was paid, and what is still due. */
  carriedPaise?: number
  carriedPaidAt?: string | null
  dueAmount?: number
}

/** B5 - an "At the venue" Buy-in: confirmed, paid to the organiser at the venue. */
type AtVenueItem = { id: string; amount: number; event: { id: string; title: string; date: string }; orgName: string }

const REFUND_CHIP: Record<'DUE' | 'AS_AGREED' | 'RECEIVED', { tone: StatusPillTone; label: keyof Dictionary['venueDirectPay'] }> = {
  DUE: { tone: 'gold', label: 'chipRefundDue' },
  AS_AGREED: { tone: 'muted', label: 'chipRefundAsAgreed' },
  RECEIVED: { tone: 'sage', label: 'chipRefundReceived' },
}

const CHIP: Record<VenueBookingChip, { tone: StatusPillTone; label: keyof Dictionary['venueDirectPay'] }> = {
  requested: { tone: 'gold', label: 'chipRequested' },
  awaitingPayment: { tone: 'gold', label: 'chipAwaitingPayment' },
  paymentMarked: { tone: 'gold', label: 'chipPaymentMarked' },
  confirmed: { tone: 'sage', label: 'chipConfirmed' },
  declined: { tone: 'error', label: 'chipDeclined' },
  expired: { tone: 'muted', label: 'chipExpired' },
  cancelled: { tone: 'muted', label: 'chipCancelled' },
}

export default function PerformanceDirectPay({ side, eventId, refreshKey = 0, onChanged }: {
  side: PerformanceParty
  eventId?: string
  /** 23 Dec B2-B - bump to reload (e.g. a slot cancelled from Upcoming Performances). */
  refreshKey?: number
  /** Called after this panel changed a slot, so the page's own lists reload too. */
  onChanged?: () => void
}) {
  const { locale, t } = useLocale()
  const v = t.venueDirectPay
  const s = t.performanceDirectPay
  const { showToast } = useToast()
  const { data: session } = useSession()
  const confirm = useConfirm()
  const [items, setItems] = useState<Item[]>([])
  const [atVenue, setAtVenue] = useState<AtVenueItem[]>([])
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    const q = eventId ? `?eventId=${encodeURIComponent(eventId)}` : ''
    fetch(`/api/performances/direct-pay${q}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data) return
        const list: Item[] = side === 'ARTIST' ? data.asArtist : data.asOrganiser
        setItems(eventId ? list.filter((x) => x.event.id === eventId) : list)
        if (side === 'ARTIST') setAtVenue(Array.isArray(data.atVenue) ? data.atVenue : [])
      })
      // Panel is additive; the page's own list still loads.
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [side, eventId, tick, refreshKey])

  const act = async (id: string, action: DirectPayAction, expected?: { expectedOutcome: CancelConfirmedOutcome }) => {
    setBusy(id)
    try {
      const res = await fetch(`/api/performances/${id}/direct-pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reference: refs[id], ...(expected ?? {}) }),
      })
      const body = await res.json().catch(() => ({}))
      // Item 6 - the refund changed since the popup opened: nothing was cancelled.
      if (!res.ok) showToast(body.reason === REFUND_CHANGED_REASON ? t.refundRule.refundChanged : body.error || 'Failed', 'error')
      setTick((n) => n + 1)
      onChanged?.()
    } finally {
      setBusy(null)
    }
  }

  // 12 Nov - cancel a CONFIRMED slot: the dialog states the refund outcome
  // (same helper the API uses) before anything changes.
  const cancelConfirmed = async (p: Item) => {
    const payerIsArtist = p.payer === 'ARTIST'
    const rule = {
      eventDate: p.event.date,
      confirmedAt: p.confirmedAt,
      onlineBuyIn: !!p.paidOnline && p.compensationType === 'BUY_IN',
      onlineFee: !!p.paidOnline && p.compensationType === 'PAID',
      actor: side,
      kind: (p.compensationType === 'PAID' ? 'PAID' : 'BUY_IN') as 'BUY_IN' | 'PAID',
    }
    const ok = await confirm({
      title: s.cancelConfirmedTitle,
      body: performanceCancelOutcomeBody({
        ...rule,
        amount: p.amount,
        payeeName: p.payeeBlock.name,
        payerName: payerIsArtist ? p.artistName : p.orgName,
        v,
        s,
        r: t.refundRule,
        locale,
      }),
      confirmLabel: s.cancel,
      cancelLabel: s.keepSlot,
      destructive: true,
    })
    if (ok) await act(p.id, 'cancelConfirmed', { expectedOutcome: performancePopupOutcome(rule) })
  }

  // R4 / GEN-2612-025 - "Pay buy-in online ₹X" / "Pay artist online ₹X":
  // order on the PAYEE's own Razorpay account, Checkout with their key, then
  // the server verifies and confirms (the partner webhook does it too if this tab closes).
  const payOnline = async (p: Item) => {
    setBusy(p.id)
    try {
      const res = await fetch(`/api/performances/${p.id}/pay-online`, { method: 'POST' })
      const order = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(order.error || s.payOnlineFailed, 'error')
        return
      }
      await loadRazorpayCheckoutScript()
      const success = await openRazorpayCheckout({
        keyId: order.keyId,
        orderId: order.orderId,
        amount: order.amount,
        currency: order.currency,
        bookingId: p.id,
        eventTitle: p.event.title,
        // S2 - payer's email, and phone only when verified (same as tickets / venue Pay online).
        prefill: buildRazorpayPrefill(prefillUserFromSession(session?.user)),
      })
      const conf = await fetch(`/api/performances/${p.id}/pay-online/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(success),
      })
      const done = await conf.json().catch(() => ({}))
      if (!conf.ok) showToast(done.error || s.payOnlineFailed, 'error')
      else showToast(done.pending ? s.payOnlinePending : s.payOnlineDone, 'success')
      setTick((n) => n + 1)
    } catch (err) {
      if ((err as { code?: string })?.code !== 'DISMISSED') showToast(s.payOnlineFailed, 'error')
    } finally {
      setBusy(null)
    }
  }

  const copy = async (id: string, upi: string) => {
    try {
      await navigator.clipboard.writeText(upi)
      setCopied(id)
    } catch {
      // Clipboard blocked: the UPI ID is on screen to copy by hand.
    }
  }

  if (items.length === 0 && atVenue.length === 0) return null
  const muted = { fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' } as const

  return (
    <section
      data-afa-performance-direct-pay
      // 23 Dec B2-C1 - the approval push opens /dashboard/artist#artist-payments.
      id={side === 'ARTIST' && !eventId ? ARTIST_PAYMENTS_ANCHOR : undefined}
      aria-label={s.title}
      style={{ marginBottom: 'var(--afa-space-6)' }}
    >
      <h2 style={{ fontSize: 'var(--afa-text-subheading)', fontWeight: 600, marginBottom: 'var(--afa-space-3)', color: 'var(--afa-text-primary)' }}>
        {s.title}
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-3)' }}>
        {atVenue.map((a) => (
          <Card key={a.id} data-afa-buyin-at-venue={a.id} style={{ padding: 'var(--afa-space-4)' }}>
            <div style={{ fontWeight: 600, color: 'var(--afa-text-primary)' }}>
              {a.event.title} · {a.orgName} · {formatDate(a.event.date, 'medium', locale)}
            </div>
            <div data-afa-pay-at-venue-line style={{ ...muted, marginTop: 'var(--afa-space-1)' }}>
              {t.artistPayMode.payAtVenue.replace('{amount}', formatINR(a.amount))}
            </div>
          </Card>
        ))}
        {items.map((p) => {
          // 23 Dec B2-A3 - the organiser cancelled the event: "Event cancelled"
          // + refund state only (no Pay / I've paid / Cancel slot), also for
          // older rows whose performance was not updated at the time.
          const eventCancelled = p.event.status === 'CANCELLED'
          const chip = eventCancelled ? 'cancelled' : performanceChip(p)
          const waiting = chip === 'awaitingPayment' || chip === 'paymentMarked'
          const iPay = p.payer === side
          // B5 - ONLINE: only the online payment (while it is offered). EITHER /
          // null keep cash/UPI under "Other ways to pay" (B2-B layout).
          const directShown = !p.payOnline || artistMayPayDirect(p.artistPaymentMode)
          // 23 Dec B2-B - online buy-in: the exact outcome for THIS show (same rule as the refund).
          const onlineBuyIn = p.compensationType === 'BUY_IN' && (!!p.payOnline || !!p.paidOnline)
          const terms = artistWithdrawRefundTerms(p.event.date)
          // Item 7 (one 7-day rule) - the same pay line wherever money is paid.
          const payRefundLine = payerGetsFullRefund(p.event.date)
            ? t.refundRule.payLineFull.replace('{date}', lastFullRefundLabel(p.event.date, locale))
            : t.refundRule.payLineNone
          const onlineTermsLine = terms.full ? payRefundLine : t.refundRule.payLineNone
          const noRefundWithdrew = !!p.paidOnline && p.compensationType === 'BUY_IN' && p.cancelledBy === 'ARTIST' && !p.onlineRefundStatus
          const canCancelConfirmed =
            !eventCancelled &&
            p.directPayStatus === 'CONFIRMED' &&
            !p.cancelledAt &&
            !hasBookingStarted(p.event.startTime ? eventStartInstant(p.event.date, p.event.startTime) : p.event.date)
          // Paid online: no cash/UPI refund chip (older rows may still carry AS_AGREED).
          const refund = p.directRefundStatus && !p.paidOnline ? REFUND_CHIP[p.directRefundStatus] : null
          const refundOpen = p.directRefundStatus === 'DUE' || p.directRefundStatus === 'AS_AGREED'
          // BUG-2612-019 part B - the payee (organiser for buy-ins, artist for fees) sees proof first, own UPI/QR collapsed.
          const payeeBlock = (
          <div
            data-afa-payee-block
            style={{
              marginTop: 'var(--afa-space-3)',
              padding: 'var(--afa-space-3)',
              borderRadius: 'var(--afa-radius-md)',
              border: '1px solid var(--afa-tint-08)',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--afa-space-2)',
            }}
          >
            <div style={{ color: 'var(--afa-text-primary)' }}>
              {v.amount}: <strong data-afa-payee-amount>{formatINR(p.dueAmount ?? p.amount)}</strong>
            </div>
            {p.payeeBlock.upiId ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
                <span style={muted}>{v.upiLabel}:</span>
                <code data-afa-payee-upi style={{ fontFamily: 'var(--font-mono)', color: 'var(--afa-text-primary)', wordBreak: 'break-all' }}>
                  {p.payeeBlock.upiId}
                </code>
                {iPay && (
                  <Button variant="outline" type="button" onClick={() => copy(p.id, p.payeeBlock.upiId as string)}>
                    {copied === p.id ? v.copied : v.copy}
                  </Button>
                )}
              </div>
            ) : (
              // B8 - no UPI ID: cash is the only other way (also under "Other ways to pay").
              <div data-afa-payee-cash-only style={muted}>{s.cashOnly}</div>
            )}
            {payeeQrToShow(p.payeeBlock.upiId, p.payeeBlock.upiQrUrl) && (
              // The payee's own UPI QR (never AFA's). Plain img: Blob URL, no next/image domain config.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                data-afa-payee-qr
                src={payeeQrToShow(p.payeeBlock.upiId, p.payeeBlock.upiQrUrl) as string}
                alt={v.upiQrAlt.replace('{payee}', p.payeeBlock.name)}
                style={{ width: '160px', height: '160px', objectFit: 'contain', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-tint-08)', background: 'var(--afa-surface-inverse)' }}
              />
            )}
            {/* 30 Nov 2026 - the separate 'does not collect or hold' note was dropped: the line below says the same. */}
            {/* S1b-c1 - all payments are direct cash/UPI; AFA never collects. */}
            {/* 23 Dec B2-B - with online payment available, no "Cash only" / "AFA doesn't collect" here. */}
            {!p.payOnline && <div data-afa-direct-pay-disclosure style={muted}>{v.payDirectLine.replace('{name}', p.payeeBlock.name)}</div>}
            {/* Item 7 (one 7-day rule, 24 Dec 2026) - last full-refund day, or no refund inside 7 days. */}
            <div data-afa-direct-pay-refund-term data-afa-pay-refund-line={payerGetsFullRefund(p.event.date) ? 'full' : 'none'} style={muted}>{payRefundLine}</div>
            <div><RefundPolicyLink /></div>
            {p.payerReference && <div style={muted}>{v.reference.replace('{ref}', p.payerReference)}</div>}
            {/* B8 - with Pay online, "Pay by" sits beside the button instead. */}
            {p.expiresAt && !p.payOnline && <div style={muted}>{v.expires.replace('{date}', formatDate(p.expiresAt, 'medium', locale))}</div>}
          </div>
          )
          return (
            <Card key={p.id} data-afa-direct-pay-performance={p.id} data-afa-direct-pay-role={iPay ? 'payer' : 'payee'} style={{ padding: 'var(--afa-space-4)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--afa-space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                  {p.event.title} · {side === 'ARTIST' ? p.orgName : p.artistName} · {formatDate(p.event.date, 'medium', locale)}
                </div>
                <span style={{ display: 'inline-flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
                  <span data-afa-direct-pay-chip={chip} {...(eventCancelled ? { 'data-afa-event-cancelled': '' } : {})}>
                    <StatusPill tone={CHIP[chip].tone}>{eventCancelled ? s.eventCancelled : v[CHIP[chip].label]}</StatusPill>
                  </span>
                  {refund && p.directRefundStatus && (
                    <span data-afa-refund-chip={p.directRefundStatus}>
                      <StatusPill tone={refund.tone}>
                        {v[refund.label].replace('{date}', p.refundReceivedAt ? formatDate(p.refundReceivedAt, 'medium', locale) : '').trim()}
                      </StatusPill>
                    </span>
                  )}
                </span>
              </div>
              <div style={{ ...muted, marginTop: 'var(--afa-space-1)' }}>
                {p.compensationType === 'BUY_IN' ? s.buyIn : s.fee}: {formatINR(p.amount)}
              </div>
              {(p.carriedPaise ?? 0) > 0 && (
                // B8 - a buy-in already paid online for this show counts here.
                <div data-afa-carried-buyin style={{ ...muted, marginTop: 'var(--afa-space-1)' }}>
                  {s.carriedLine
                    .replace('{amount}', formatINR((p.carriedPaise ?? 0) / 100))
                    .replace('{date}', p.carriedPaidAt ? carryDayLabel(p.carriedPaidAt) : '')}
                </div>
              )}

              {p.paidOnline && (
                // R4 - paid online into the payee's Razorpay account; "refunded in full" only after
                // refund.processed. A cancelled fee paid online: no automatic refund ("agree with the artist").
                <div data-afa-paid-online style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {p.onlineRefundStatus === 'PROCESSED'
                    ? v.paidOnlineRefunded.replace('{amount}', formatINR(p.amount))
                    : v.paidOnlineLine.replace('{amount}', formatINR(p.amount))}
                  {/* One 7-day rule (24 Dec 2026) - a cancelled fee paid online is repaid by
                      hand: DUE (with its pay-back day) or no refund, never "agree with the artist". */}
                  {p.cancelledAt && p.compensationType === 'PAID' && !p.onlineRefundStatus && (
                    <> · <span data-afa-fee-repay={artistCancelOutcome({ kind: 'PAID', cancelledBy: p.cancelledBy === 'ARTIST' ? 'ARTIST' : 'ORGANISER', eventDate: p.event.date, now: p.cancelledAt }) === 'FULL' ? 'due' : 'none'}>
                      {artistCancelOutcome({ kind: 'PAID', cancelledBy: p.cancelledBy === 'ARTIST' ? 'ARTIST' : 'ORGANISER', eventDate: p.event.date, now: p.cancelledAt }) === 'FULL'
                        ? `${t.refundRule.popupFull.replace('{amount}', formatINR(p.amount))} ${t.refundRule.payBackBy.replace('{date}', formatDate(dayKeyToDate(refundDueByDay(p.cancelledAt)), 'medium', locale))}`
                        : t.refundRule.noRefundLine}
                    </span></>
                  )}
                  {eventCancelled && p.compensationType === 'BUY_IN' && p.onlineRefundStatus === 'PENDING' && (
                    <> · <span data-afa-event-cancelled-refunding>{s.eventCancelledRefunding.replace('{amount}', formatINR(p.amount))}</span></>
                  )}
                  {/* B4 D (23 Dec) - owed, waiting for the organiser's Razorpay balance. */}
                  {eventCancelled && p.compensationType === 'BUY_IN' && p.onlineRefundStatus === 'FAILED' && (
                    <> · <span data-afa-event-cancelled-refund-waiting>{t.ticketsPage.refundPendingTemplate.replace('{amount}', p.amount.toLocaleString('en-IN'))}</span></>
                  )}
                </div>
              )}

              {/* Item 5 (one 7-day rule) - DUE names its pay-back day; "no refund" is a clear line, never nothing. */}
              {p.cancelledAt && p.directRefundStatus === 'DUE' && !p.paidOnline && (
                <div data-afa-refund-due-by style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {t.refundRule.payBackBy.replace('{date}', refundDueByLabel(p.cancelledAt, locale))}
                </div>
              )}
              {!eventCancelled && !noRefundWithdrew && directPayNoRefund(p) && (
                <div data-afa-no-refund-rule style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>{t.refundRule.noRefundLine}</div>
              )}
              {noRefundWithdrew && (
                <div data-afa-no-refund-withdrew style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {s.cancelledNoRefundOnline.replaceAll('{days}', String(ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS))}
                </div>
              )}

              {chip === 'cancelled' && p.cancelledBy && p.cancelledAt && (
                // Batch 4 A2 item 4 - the automatic cancel, not "by the organiser".
                <div data-afa-cancelled-by={rowCancelledAutomatically(p, p.event.autoCancelledAt) ? 'AUTO' : p.cancelledBy} style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {rowCancelledAutomatically(p, p.event.autoCancelledAt)
                    ? t.eventDetailPage.cancelledAutomatically
                    : v.cancelledByLine
                        .replace('{who}', p.cancelledBy === 'ARTIST' ? s.partyArtist : v.partyOrganiser)
                        .replace('{date}', formatDate(p.cancelledAt, 'medium', locale))}
                </div>
              )}

              {(canCancelConfirmed || (iPay && refundOpen && !p.paidOnline)) && (
                <div style={{ marginTop: 'var(--afa-space-3)', display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                  {iPay && refundOpen && !p.paidOnline && (
                    <Button type="button" data-afa-refund-received-btn disabled={busy === p.id} onClick={() => act(p.id, 'refundReceived')}>
                      {v.iReceivedRefund}
                    </Button>
                  )}
                  {canCancelConfirmed && (
                    <Button variant="outline" type="button" data-afa-cancel-confirmed-btn disabled={busy === p.id} onClick={() => cancelConfirmed(p)}>
                      {s.cancel}
                    </Button>
                  )}
                  {canCancelConfirmed && iPay && side === 'ARTIST' && p.paidOnline && p.compensationType === 'BUY_IN' && (
                    <span data-afa-online-withdraw-terms={terms.full ? 'full' : 'none'} style={muted}>{onlineTermsLine}</span>
                  )}
                </div>
              )}

              {/* 23 Dec B2-B - Pay online first, with this show's exact refund outcome; cash/UPI under "Other ways to pay". */}
              {waiting && iPay && chip === 'awaitingPayment' && p.payOnline && (
                <div data-afa-pay-online-block style={{ marginTop: 'var(--afa-space-3)', display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                  <Button type="button" data-afa-pay-online-btn={p.payOnline.kind} disabled={busy === p.id} onClick={() => payOnline(p)}>
                    {(p.payOnline.kind === 'BUY_IN' ? s.payBuyInOnline : s.payArtistOnline).replace('{amount}', formatINR(p.payOnline.amountPaise / 100))}
                  </Button>
                  {p.expiresAt && (
                    // B8 - the deadline right beside the Pay button.
                    <span data-afa-pay-by style={{ color: 'var(--afa-text-primary)', fontWeight: 600 }}>{s.payBy.replace('{date}', formatDate(p.expiresAt, 'dateTime', locale))}</span>
                  )}
                  {/* Item 7 - the same pay line for a buy-in and an artist fee. */}
                  <span {...(onlineBuyIn ? { 'data-afa-online-withdraw-terms': terms.full ? 'full' : 'none' } : {})} data-afa-pay-refund-line={payerGetsFullRefund(p.event.date) ? 'full' : 'none'} style={muted}>{onlineBuyIn ? onlineTermsLine : payRefundLine}</span>
                  <RefundPolicyLink style={{ marginTop: 0 }} />
                </div>
              )}
              {waiting && iPay && p.payOnline && directShown && (
                <div data-afa-other-ways-to-pay style={{ marginTop: 'var(--afa-space-3)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>{s.otherWaysToPay}</div>
              )}
              {waiting && iPay && directShown && payeeBlock}
              {waiting && !iPay && (
                <DirectPayPayeeProof
                  v={v}
                  locale={locale}
                  amount={p.amount}
                  payerName={p.payer === 'ARTIST' ? p.artistName : p.orgName}
                  marked={chip === 'paymentMarked'}
                  paidMarkedAt={p.paidMarkedAt}
                  reference={p.payerReference}
                />
              )}

              {waiting && (
                <div style={{ marginTop: 'var(--afa-space-3)', display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                  {/* B8 - no UPI ID: cash only, so no UPI reference to ask for. */}
                  {iPay && chip === 'awaitingPayment' && directShown && (
                    <>
                      {p.payeeBlock.upiId && <UtrField
                        id={p.id}
                        value={refs[p.id] ?? ''}
                        onChange={(val) => setRefs((r) => ({ ...r, [p.id]: val }))}
                        label={v.referenceLabel}
                        help={s.referenceHelp}
                        unusual={v.utrUnusual}
                      />}
                      <Button type="button" disabled={busy === p.id} onClick={() => act(p.id, 'markPaid')}>
                        {v.iPaid}
                      </Button>
                    </>
                  )}
                  {iPay && chip === 'paymentMarked' && <span style={muted}>{s.waitingPayee}</span>}
                  {!iPay && (
                    <>
                      <Button type="button" disabled={busy === p.id} onClick={() => act(p.id, 'confirmReceived')}>
                        {v.confirmReceived}
                      </Button>
                    </>
                  )}
                  <Button variant="outline" type="button" disabled={busy === p.id} onClick={() => act(p.id, 'cancel')}>
                    {iPay ? s.cancel : s.decline}
                  </Button>
                </div>
              )}

              {waiting && !iPay && (
                <details data-afa-payee-own-details style={{ marginTop: 'var(--afa-space-3)' }}>
                  <summary style={{ cursor: 'pointer', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' }}>{v.yourPaymentDetails}</summary>
                  {payeeBlock}
                </details>
              )}
            </Card>
          )
        })}
      </div>
    </section>
  )
}
