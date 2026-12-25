'use client'

// D2 (Hitesh, 8 Nov) - direct-payment venue bookings for one side:
// status chip, payee block (venue named, owner's UPI ID with copy, amount,
// the "AforAudience does not collect" note) and that side's action button.
// AFA never shows its own UPI/QR. Design tokens only.

import { refundRemainingPaise } from '@/lib/refund-owed'
import VenueTurnLine from '@/components/dashboard/VenueTurnLine'
import { useEffect, useState } from 'react'
import { directPayCardId } from '@/lib/direct-pay-honesty'
import { Card, StatusPill, Button, type StatusPillTone } from '@/components/dashboard/VenuePortalUI'
import UtrField from '@/components/dashboard/UtrField'
import DirectPayPayeeProof from '@/components/dashboard/DirectPayPayeeProof'
import { useToast } from '@/components/Toast'
import { useConfirm } from '@/components/ConfirmDialog'
import { REFUND_CHANGED_REASON, lastFullRefundLabel, payerGetsFullRefund, refundDueByLabel } from '@/lib/refund-rule'
import { formatDate } from '@/lib/format-date'
import { rowCancelledAutomatically } from '@/lib/event-cancellation'
import { formatINR } from '@/lib/money-display'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { refreshBadgeCounts } from '@/lib/badge-refresh'
import { payModeCopy } from '@/lib/direct-pay-mode-copy'
import { loadRazorpayCheckoutScript, openRazorpayCheckout } from '@/lib/razorpay-checkout'
import { buildRazorpayPrefill, prefillUserFromSession } from '@/lib/razorpay-prefill'
import { useSession } from 'next-auth/react'
import { cardSettled, CARD_POLL_MS, CARD_POLL_TRIES } from '@/lib/venue-slot'
import {
  venueBookingChip,
  cancelConfirmedOutcome,
  directPayNoRefund,
  type CancelConfirmedOutcome,
  hasBookingStarted,
  payeeQrToShow,
  type VenueBookingChip,
  type DirectPayAction,
} from '@/lib/venue-direct-pay'
import RefundPolicyLink from '@/components/RefundPolicyLink'

type Item = {
  id: string
  status: string
  amount: number
  fromDate: string
  directPayStatus: string | null
  payerReference: string | null
  paidMarkedAt?: string | null
  expiresAt: string | null
  confirmedAt?: string | null
  directRefundStatus?: 'DUE' | 'AS_AGREED' | 'RECEIVED' | null
  cancelledBy?: 'ORGANISER' | 'VENUE_OWNER' | 'ARTIST' | null
  cancelledAt?: string | null
  refundReceivedAt?: string | null
  venue: { name: string; city: string }
  organiser: { orgName: string }
  payee: { name: string; venueName: string; upiId: string | null; upiQrUrl?: string | null }
  /** R3 / GEN-2612-024 - set only when the organiser may pay the owner online (flag ON + owner connected). */
  payOnline?: { amountPaise: number } | null
  paidOnline?: boolean
  onlineRefundStatus?: 'PENDING' | 'PROCESSED' | 'FAILED' | null
  // R2 fix - owed refund (FAILED = balance too low, retried hourly).
  onlineRefundOwedPaise?: number | null
  onlineRefundedPaise?: number | null
  /** B1 (23 Dec) - refund reason (slot_conflict = the slot was already booked). */
  onlineRefundReason?: string | null
  /** B1 - another CONFIRMED booking now holds this slot: no pay step. */
  slotTaken?: boolean
  /** Part C - the event this booking is for (title shown first). */
  event?: { title: string; autoCancelledAt?: string | null } | null
  /** Part C - CONFIRMED tickets on the event (cancel popup mentions them). */
  ticketsSold?: number
}

type Strings = Dictionary['venueDirectPay']

const REFUND_CHIP: Record<'DUE' | 'AS_AGREED' | 'RECEIVED', { tone: StatusPillTone; label: keyof Strings }> = {
  DUE: { tone: 'gold', label: 'chipRefundDue' },
  AS_AGREED: { tone: 'muted', label: 'chipRefundAsAgreed' },
  RECEIVED: { tone: 'sage', label: 'chipRefundReceived' },
}

const CHIP: Record<VenueBookingChip, { tone: StatusPillTone; label: keyof Strings }> = {
  requested: { tone: 'gold', label: 'chipRequested' },
  awaitingPayment: { tone: 'gold', label: 'chipAwaitingPayment' },
  paymentMarked: { tone: 'gold', label: 'chipPaymentMarked' },
  confirmed: { tone: 'sage', label: 'chipConfirmed' },
  declined: { tone: 'error', label: 'chipDeclined' },
  expired: { tone: 'muted', label: 'chipExpired' },
  cancelled: { tone: 'muted', label: 'chipCancelled' },
}

async function fetchItems(side: 'ORGANISER' | 'VENUE_OWNER'): Promise<Item[] | null> {
  try {
    const res = await fetch('/api/venue-bookings/direct-pay')
    if (!res.ok) return null
    const data = await res.json()
    return side === 'ORGANISER' ? data.asOrganiser : data.asOwner
  } catch {
    // Panel is additive; the page's own list still loads.
    return null
  }
}

// BUG-2612-004 - onChange runs after every successful action so the parent
// page (e.g. the venue Bookings revenue tiles) can refetch without a reload.
export default function DirectPayBookings({
  side,
  onChange,
  onCount,
}: {
  side: 'ORGANISER' | 'VENUE_OWNER'
  onChange?: () => void
  /** BUG-2612-026 - how many cards this panel shows, so the page's empty state can hide. */
  onCount?: (n: number) => void
}) {
  const { locale, t } = useLocale()
  const s = t.venueDirectPay
  const { showToast } = useToast()
  const confirm = useConfirm()
  const { data: session } = useSession()
  const [items, setItems] = useState<Item[]>([])
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    fetchItems(side).then((list) => {
      if (alive && list) {
        setItems(list)
        onCount?.(list.length)
        // BUG-2612-021 - "Pay now" links here as #booking-<id>; the cards load
        // after the page, so scroll to the anchored one once it exists.
        const hash = typeof window !== 'undefined' ? window.location.hash.slice(1) : ''
        if (hash && list.some((b) => directPayCardId(b.id) === hash)) {
          requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: 'start' }))
        }
      }
    })
    return () => {
      alive = false
    }
  }, [side, tick])

  const act = async (id: string, action: DirectPayAction, expected?: { expectedOutcome: CancelConfirmedOutcome }) => {
    setBusy(id)
    try {
      const res = await fetch(`/api/venue-bookings/${id}/direct-pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reference: refs[id], ...(expected ?? {}) }),
      })
      const body = await res.json().catch(() => ({}))
      // Item 6 - the refund changed since the popup opened (midnight passed): nothing was cancelled.
      if (!res.ok) showToast(body.reason === REFUND_CHANGED_REASON ? t.refundRule.refundChanged : body.error || 'Failed', 'error')
      setTick((n) => n + 1)
      refreshBadgeCounts()
      if (res.ok) onChange?.()
    } finally {
      setBusy(null)
    }
  }

  // 12 Nov - cancel after CONFIRMED: the dialog states the refund outcome
  // (same helper the API uses) before anything changes.
  const cancelConfirmed = async (b: Item) => {
    // Part C (23 Dec) - paid online: refunded in full from the owner's
    // Razorpay account. Never "AforAudience does not hold this money" /
    // "refunds directly" / the 15-day term (the owner would pay twice).
    // One 7-day rule (24 Dec 2026): the owner (receiver) cancelling = full;
    // the organiser (payer) = full at 7+ India days, else no refund.
    const ruleSide = side === 'ORGANISER' ? 'PAYER' : 'RECEIVER'
    if (b.paidOnline) {
      const amount = formatINR(b.amount)
      const onlineOutcome = cancelConfirmedOutcome(b.fromDate, Date.now(), true, ruleSide)
      const line = onlineOutcome === 'NO_REFUND'
        ? t.refundRule.popupNone
        : side === 'VENUE_OWNER'
          ? s.cancelOnlineOwnerLine.replace('{amount}', amount).replace('{organiser}', b.organiser.orgName)
          : s.cancelOnlineOrganiserLine.replace('{amount}', amount).replace('{venue}', b.venue.name)
      const okOnline = await confirm({
        title: s.cancelConfirmedTitle,
        body: (
          <>
          <span data-afa-cancel-outcome={onlineOutcome === 'NO_REFUND' ? 'ONLINE_NONE' : 'ONLINE'}>
            {line}
            {(b.ticketsSold ?? 0) > 0 && (
              <>
                <br />
                <span data-afa-cancel-tickets-sold>{s.cancelTicketsSoldLine.replace('{count}', String(b.ticketsSold))}</span>
              </>
            )}
          </span>
          <br />
          <RefundPolicyLink />
          </>
        ),
        confirmLabel: s.cancel,
        cancelLabel: s.keepBooking,
        destructive: true,
      })
      if (okOnline) await act(b.id, 'cancelConfirmed', { expectedOutcome: onlineOutcome })
      return
    }
    const outcome = cancelConfirmedOutcome(b.fromDate, Date.now(), b.confirmedAt != null, ruleSide)
    const line =
      outcome === 'DUE'
        ? `${t.refundRule.popupFull.replace('{amount}', formatINR(b.amount))} ${t.refundRule.payBackBy.replace('{date}', refundDueByLabel(Date.now(), locale))}`
        : outcome === 'NO_REFUND'
          ? t.refundRule.popupNone
          : s.cancelOutcomeNone
    const ok = await confirm({
      title: s.cancelConfirmedTitle,
      body: (
        <>
          <span data-afa-cancel-outcome={outcome ?? 'NONE'}>
            {line}
            {outcome === 'DUE' && (
              <>
                <br />
                {s.cancelOutcomeNote}
              </>
            )}
          </span>
          <br />
          <RefundPolicyLink />
        </>
      ),
      confirmLabel: s.cancel,
      cancelLabel: s.keepBooking,
      destructive: true,
    })
    if (ok) await act(b.id, 'cancelConfirmed', { expectedOutcome: outcome })
  }

  // R3 / GEN-2612-024 - "Pay online ₹X": order on the venue owner's own
  // Razorpay account, Checkout with the owner's key, then the server
  // verifies and confirms (the partner webhook confirms it too if this tab closes).
  const payOnline = async (b: Item) => {
    setBusy(b.id)
    try {
      const res = await fetch(`/api/venue-bookings/${b.id}/pay-online`, { method: 'POST' })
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
        bookingId: b.id,
        eventTitle: b.payee.venueName,
        // S2 - organiser's email, and phone only when verified.
        prefill: buildRazorpayPrefill(prefillUserFromSession(session?.user)),
      })
      const conf = await fetch(`/api/venue-bookings/${b.id}/pay-online/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(success),
      })
      const done = await conf.json().catch(() => ({}))
      if (!conf.ok) showToast(done.error || s.payOnlineFailed, 'error')
      else showToast(done.pending ? s.payOnlinePending : s.payOnlineDone, 'success')
      setTick((n) => n + 1)
      // B1 (23 Dec) - the card follows the booking to its real state
      // (confirmed / refund in progress) without a manual refresh.
      void pollUntilSettled(b.id)
      refreshBadgeCounts()
      if (conf.ok) onChange?.()
    } catch (err) {
      if ((err as { code?: string })?.code !== 'DISMISSED') showToast(s.payOnlineFailed, 'error')
    } finally {
      setBusy(null)
    }
  }

  const pollUntilSettled = async (id: string) => {
    for (let i = 0; i < CARD_POLL_TRIES; i++) {
      await new Promise((r) => setTimeout(r, CARD_POLL_MS))
      const list = await fetchItems(side)
      if (!list) continue
      setItems(list)
      if (cardSettled(list.find((x) => x.id === id))) {
        refreshBadgeCounts()
        onChange?.()
        return
      }
    }
  }

  // BUG-2612-036 - cash-only: no UTR to give; the shared confirm dialog asks once, then marks paid.
  const markPaidCash = async (b: Item) => {
    const ok = await confirm({
      title: s.paidCashConfirmTitle,
      body: s.paidCashConfirmBody.replace('{amount}', formatINR(b.amount)).replace('{name}', b.payee.venueName),
      confirmLabel: s.iPaidCash,
    })
    if (ok) await act(b.id, 'markPaid')
  }

  const copy = async (id: string, upi: string) => {
    try {
      await navigator.clipboard.writeText(upi)
      setCopied(id)
    } catch {
      // Clipboard blocked: the UPI ID is on screen to copy by hand.
    }
  }

  if (items.length === 0) return null

  const muted = { fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' } as const

  return (
    <section data-afa-direct-pay-list aria-label={s.title} style={{ marginBottom: 'var(--afa-space-6)' }}>
      <h2 style={{ fontSize: 'var(--afa-text-subheading)', fontWeight: 600, marginBottom: 'var(--afa-space-3)', color: 'var(--afa-text-primary)' }}>
        {s.title}
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-3)' }}>
        {items.map((b) => {
          const chip0 = venueBookingChip(b)
          // B1 (23 Dec) - a refund running (e.g. slot_conflict) or a slot another
          // booking now holds: never "Awaiting payment", "I've paid", "Pay online"
          // or "Confirm payment received".
          const refunding = Boolean(b.onlineRefundStatus)
          const payBlocked = refunding || Boolean(b.slotTaken)
          const chip: VenueBookingChip = refunding && (chip0 === 'awaitingPayment' || chip0 === 'paymentMarked') ? 'cancelled' : chip0
          const waiting = chip === 'awaitingPayment' || chip === 'paymentMarked'
          const canCancelConfirmed = b.directPayStatus === 'CONFIRMED' && !hasBookingStarted(b.fromDate)
          const refund = b.directRefundStatus ? REFUND_CHIP[b.directRefundStatus] : null
          // BUG-2612-019 part B - the venue owner is the payee: proof first, own UPI/QR collapsed at the bottom.
          const isPayee = side === 'VENUE_OWNER'
          // BUG-2612-036 - cash-only venue (no UPI ID): no UPI wording, no UTR; no Expires once marked paid.
          const mode = payModeCopy({ upiId: b.payee.upiId, directPayStatus: b.directPayStatus })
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
              {s.amount}: <strong data-afa-payee-amount>{formatINR(b.amount)}</strong>
            </div>
            {b.payee.upiId ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
                <span style={muted}>{s.upiLabel}:</span>
                <code data-afa-payee-upi style={{ fontFamily: 'var(--font-mono)', color: 'var(--afa-text-primary)', wordBreak: 'break-all' }}>
                  {b.payee.upiId}
                </code>
                <Button variant="outline" type="button" onClick={() => copy(b.id, b.payee.upiId as string)}>
                  {copied === b.id ? s.copied : s.copy}
                </Button>
              </div>
            ) : (
              <div data-afa-payee-cash-only style={muted}>{s.cashOnly}</div>
            )}
            {payeeQrToShow(b.payee.upiId, b.payee.upiQrUrl) && (
              // D2b - the owner's own UPI QR (never AFA's). Plain img: Blob URL, no next/image domain config.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                data-afa-payee-qr
                src={payeeQrToShow(b.payee.upiId, b.payee.upiQrUrl) as string}
                alt={s.upiQrAlt.replace('{payee}', b.payee.venueName)}
                style={{ width: '160px', height: '160px', objectFit: 'contain', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-tint-08)', background: 'var(--afa-surface-inverse)' }}
              />
            )}
            {/* 30 Nov 2026 - the separate 'does not collect or hold' note was dropped: the line below says the same. */}
            {/* S1b-c1 - all payments are direct cash/UPI; AFA never collects. */}
            <div data-afa-direct-pay-disclosure style={muted}>{mode.payLine === 'payDirectCashLine' ? s.payDirectCashLine.replace('{name}', b.payee.venueName) : s.payDirectLine.replace('{name}', b.payee.venueName)}</div>
            {/* Item 7 (one 7-day rule, 24 Dec 2026) - where money is paid: the last full-refund day, or no refund inside 7 days. */}
            <div data-afa-direct-pay-refund-term data-afa-pay-refund-line={payerGetsFullRefund(b.fromDate) ? 'full' : 'none'} style={muted}>
              {payerGetsFullRefund(b.fromDate) ? t.refundRule.payLineFull.replace('{date}', lastFullRefundLabel(b.fromDate, locale)) : t.refundRule.payLineNone}
            </div>
            <div><RefundPolicyLink /></div>
            {b.payerReference && <div style={muted}>{s.reference.replace('{ref}', b.payerReference)}</div>}
            {b.expiresAt && mode.showExpires && <div data-afa-direct-pay-expires style={muted}>{s.expires.replace('{date}', formatDate(b.expiresAt, 'medium', locale))}</div>}
          </div>
          )
          return (
            <Card key={b.id} id={directPayCardId(b.id)} data-afa-direct-pay-booking={b.id} style={{ padding: 'var(--afa-space-4)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--afa-space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                  {b.event?.title && <span data-afa-booking-event-title>{b.event.title} · </span>}
                  {side === 'ORGANISER' ? b.venue.name : b.organiser.orgName} · {formatDate(b.fromDate, 'medium', locale)}
                </div>
                <span style={{ display: 'inline-flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
                  <span data-afa-direct-pay-chip={chip}>
                    <StatusPill tone={CHIP[chip].tone}>{s[CHIP[chip].label]}</StatusPill>
                  </span>
                  {refund && b.directRefundStatus && (
                    <span data-afa-refund-chip={b.directRefundStatus}>
                      <StatusPill tone={refund.tone}>
                        {s[refund.label].replace('{date}', b.refundReceivedAt ? formatDate(b.refundReceivedAt, 'medium', locale) : '').trim()}
                      </StatusPill>
                    </span>
                  )}
                </span>
              </div>

              {/* Item 5 (one 7-day rule) - DUE names its pay-back day; "no refund" is a clear line, never nothing. */}
              {b.cancelledAt && b.directRefundStatus === 'DUE' && !b.paidOnline && (
                <div data-afa-refund-due-by style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {t.refundRule.payBackBy.replace('{date}', refundDueByLabel(b.cancelledAt, locale))}
                </div>
              )}
              {directPayNoRefund(b) && (
                <div data-afa-no-refund-rule style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>{t.refundRule.noRefundLine}</div>
              )}

              {b.onlineRefundReason === 'slot_conflict' && b.onlineRefundStatus && b.onlineRefundStatus !== 'PROCESSED' && (
                <div data-afa-refund-slot-conflict style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {s.refundSlotConflict.replace('{amount}', formatINR((b.onlineRefundOwedPaise ?? Math.round(b.amount * 100)) / 100))}
                </div>
              )}
              {b.slotTaken && !b.onlineRefundStatus && (chip0 === 'awaitingPayment' || chip0 === 'paymentMarked') && (
                <div data-afa-slot-taken style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>{s.slotTakenLine}</div>
              )}

              {b.paidOnline && !(b.onlineRefundReason === 'slot_conflict' && b.onlineRefundStatus !== 'PROCESSED') && (
                // R3 - paid online into the owner's Razorpay account (confirmed = green chip above);
                // "refunded in full" only once refund.processed arrives (PENDING = Refund due chip).
                <div data-afa-paid-online style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {b.onlineRefundStatus === 'PROCESSED'
                    ? s.paidOnlineRefunded.replace('{amount}', formatINR((b.onlineRefundedPaise ?? Math.round(b.amount * 100)) / 100))
                    : b.onlineRefundStatus === 'FAILED'
                      ? s.paidOnlineRefundPending.replace('{amount}', formatINR(refundRemainingPaise(b.onlineRefundOwedPaise ?? Math.round(b.amount * 100), b.onlineRefundedPaise ?? null) / 100))
                      : s.paidOnlineLine.replace('{amount}', formatINR(b.amount))}
                </div>
              )}

              {/* GEN-2612-018 - whose turn it is, same rule as the organiser event page. */}
              <div style={{ marginTop: 'var(--afa-space-3)' }}>
                <VenueTurnLine booking={b} viewer={side} ownerName={b.payee?.venueName || b.venue.name} />
              </div>

              {side === 'ORGANISER' && chip === 'cancelled' && b.cancelledBy === 'VENUE_OWNER' && b.confirmedAt && (
                <div data-afa-owner-cancelled-confirmed style={{ ...muted, marginTop: 'var(--afa-space-2)', fontWeight: 600 }}>{s.ownerCancelledConfirmedLine}</div>
              )}
              {b.paidOnline && chip === 'cancelled' && b.onlineRefundStatus && b.onlineRefundStatus !== 'PROCESSED' && b.onlineRefundReason !== 'slot_conflict' && (
                <div data-afa-online-refund-line style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {side === 'VENUE_OWNER'
                    ? s.cancelOnlineOwnerLine.replace('{amount}', formatINR(b.amount)).replace('{organiser}', b.organiser.orgName)
                    : s.cancelOnlineOrganiserLine.replace('{amount}', formatINR(b.amount)).replace('{venue}', b.venue.name)}
                </div>
              )}
              {chip === 'cancelled' && b.cancelledBy && b.cancelledAt && (
                // Batch 4 A2 item 4 - the automatic cancel, not "by the organiser".
                <div data-afa-cancelled-by={rowCancelledAutomatically(b, b.event?.autoCancelledAt) ? 'AUTO' : b.cancelledBy} style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {rowCancelledAutomatically(b, b.event?.autoCancelledAt)
                    ? t.eventDetailPage.cancelledAutomatically
                    : s.cancelledByLine
                        .replace('{who}', b.cancelledBy === 'ORGANISER' ? s.partyOrganiser : s.partyVenueOwner)
                        .replace('{date}', formatDate(b.cancelledAt, 'medium', locale))}
                </div>
              )}

              {(canCancelConfirmed ||
                (side === 'ORGANISER' && !b.paidOnline && (b.directRefundStatus === 'DUE' || b.directRefundStatus === 'AS_AGREED'))) && (
                <div style={{ marginTop: 'var(--afa-space-3)', display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                  {side === 'ORGANISER' && !b.paidOnline && (b.directRefundStatus === 'DUE' || b.directRefundStatus === 'AS_AGREED') && (
                    <Button type="button" data-afa-refund-received-btn disabled={busy === b.id} onClick={() => act(b.id, 'refundReceived')}>
                      {s.iReceivedRefund}
                    </Button>
                  )}
                  {canCancelConfirmed && (
                    <Button variant="outline" type="button" data-afa-cancel-confirmed-btn disabled={busy === b.id} onClick={() => cancelConfirmed(b)}>
                      {s.cancel}
                    </Button>
                  )}
                </div>
              )}

              {waiting && !isPayee && !payBlocked && payeeBlock}
              {waiting && isPayee && (
                <DirectPayPayeeProof
                  v={s}
                  locale={locale}
                  amount={b.amount}
                  payerName={b.organiser.orgName}
                  marked={chip === 'paymentMarked'}
                  paidMarkedAt={b.paidMarkedAt}
                  reference={b.payerReference}
                  cashOnly={mode.cash}
                />
              )}

              {waiting && (
                <div style={{ marginTop: 'var(--afa-space-3)', display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                  {side === 'ORGANISER' && chip === 'awaitingPayment' && !payBlocked && b.payOnline && (
                    <Button type="button" data-afa-pay-online-btn disabled={busy === b.id} onClick={() => payOnline(b)}>
                      {s.payOnline.replace('{amount}', formatINR(b.payOnline.amountPaise / 100))}
                    </Button>
                  )}
                  {/* Item 7 (one 7-day rule) - beside Pay: the last full-refund day, or no refund inside 7 days. */}
                  {side === 'ORGANISER' && chip === 'awaitingPayment' && !payBlocked && b.payOnline && (
                    <span data-afa-pay-refund-line={payerGetsFullRefund(b.fromDate) ? 'full' : 'none'} style={muted}>
                      {payerGetsFullRefund(b.fromDate) ? t.refundRule.payLineFull.replace('{date}', lastFullRefundLabel(b.fromDate, locale)) : t.refundRule.payLineNone}
                    </span>
                  )}
                  {side === 'ORGANISER' && chip === 'awaitingPayment' && !payBlocked && b.payOnline && <RefundPolicyLink style={{ marginTop: 0 }} />}
                  {side === 'ORGANISER' && chip === 'awaitingPayment' && !payBlocked && mode.cash && (
                    <Button type="button" data-afa-paid-cash-btn disabled={busy === b.id} onClick={() => markPaidCash(b)}>
                      {s.iPaidCash}
                    </Button>
                  )}
                  {side === 'ORGANISER' && chip === 'awaitingPayment' && !payBlocked && !mode.cash && (
                    <>
                      <UtrField
                        id={b.id}
                        value={refs[b.id] ?? ''}
                        onChange={(val) => setRefs((r) => ({ ...r, [b.id]: val }))}
                        label={s.referenceLabel}
                        help={s.referenceHelp}
                        unusual={s.utrUnusual}
                      />
                      <Button type="button" disabled={busy === b.id} onClick={() => act(b.id, 'markPaid')}>
                        {s.iPaid}
                      </Button>
                    </>
                  )}
                  {side === 'ORGANISER' && chip === 'paymentMarked' && <span style={muted}>{s.waitingOwner}</span>}
                  {side === 'VENUE_OWNER' && !payBlocked && (
                    <>
                      <Button type="button" disabled={busy === b.id} onClick={() => act(b.id, 'confirmReceived')}>
                        {s.confirmReceived}
                      </Button>
                    </>
                  )}
                  <Button variant="outline" type="button" disabled={busy === b.id} onClick={() => act(b.id, 'cancel')}>
                    {s.cancel}
                  </Button>
                </div>
              )}

              {waiting && isPayee && (
                <details data-afa-payee-own-details style={{ marginTop: 'var(--afa-space-3)' }}>
                  <summary style={{ cursor: 'pointer', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' }}>{s.yourPaymentDetails}</summary>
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
