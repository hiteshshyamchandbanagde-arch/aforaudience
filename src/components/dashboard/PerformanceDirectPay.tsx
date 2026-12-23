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
import { performanceCancelOutcomeBody } from '@/components/dashboard/performance-cancel-outcome'
import { DIRECT_PAY_FULL_REFUND_MIN_DAYS } from '@/lib/direct-pay-terms'
import { formatDate } from '@/lib/format-date'
import { formatINR } from '@/lib/money-display'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { hasBookingStarted, payeeQrToShow, type DirectPayAction, type VenueBookingChip } from '@/lib/venue-direct-pay'
import { eventStartInstant } from '@/lib/refund-policy'
import { performanceChip, type PerformanceParty } from '@/lib/performance-direct-pay'
import { loadRazorpayCheckoutScript, openRazorpayCheckout } from '@/lib/razorpay-checkout'
import { buildRazorpayPrefill, prefillUserFromSession } from '@/lib/razorpay-prefill'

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
  event: { id: string; title: string; date: string; startTime?: string }
  artistName: string
  orgName: string
  payeeBlock: { name: string; upiId: string | null; upiQrUrl: string | null }
  /** R4 / GEN-2612-025 - set only when the viewer (payer) may pay online (flag ON + payee connected). */
  payOnline?: { amountPaise: number; kind: 'BUY_IN' | 'PAID' } | null
  paidOnline?: boolean
  onlineRefundStatus?: string | null
}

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

export default function PerformanceDirectPay({ side, eventId }: { side: PerformanceParty; eventId?: string }) {
  const { locale, t } = useLocale()
  const v = t.venueDirectPay
  const s = t.performanceDirectPay
  const { showToast } = useToast()
  const { data: session } = useSession()
  const confirm = useConfirm()
  const [items, setItems] = useState<Item[]>([])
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
      })
      // Panel is additive; the page's own list still loads.
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [side, eventId, tick])

  const act = async (id: string, action: DirectPayAction) => {
    setBusy(id)
    try {
      const res = await fetch(`/api/performances/${id}/direct-pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reference: refs[id] }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) showToast(body.error || 'Failed', 'error')
      setTick((n) => n + 1)
    } finally {
      setBusy(null)
    }
  }

  // 12 Nov - cancel a CONFIRMED slot: the dialog states the refund outcome
  // (same helper the API uses) before anything changes.
  const cancelConfirmed = async (p: Item) => {
    const payerIsArtist = p.payer === 'ARTIST'
    const ok = await confirm({
      title: s.cancelConfirmedTitle,
      body: performanceCancelOutcomeBody({
        eventDate: p.event.date,
        confirmedAt: p.confirmedAt,
        amount: p.amount,
        payeeName: p.payeeBlock.name,
        payerName: payerIsArtist ? p.artistName : p.orgName,
        v,
        s,
      }),
      confirmLabel: s.cancel,
      cancelLabel: s.keepSlot,
      destructive: true,
    })
    if (ok) await act(p.id, 'cancelConfirmed')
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

  if (items.length === 0) return null
  const muted = { fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' } as const

  return (
    <section data-afa-performance-direct-pay aria-label={s.title} style={{ marginBottom: 'var(--afa-space-6)' }}>
      <h2 style={{ fontSize: 'var(--afa-text-subheading)', fontWeight: 600, marginBottom: 'var(--afa-space-3)', color: 'var(--afa-text-primary)' }}>
        {s.title}
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-3)' }}>
        {items.map((p) => {
          const chip = performanceChip(p)
          const waiting = chip === 'awaitingPayment' || chip === 'paymentMarked'
          const iPay = p.payer === side
          const canCancelConfirmed =
            p.directPayStatus === 'CONFIRMED' &&
            !p.cancelledAt &&
            !hasBookingStarted(p.event.startTime ? eventStartInstant(p.event.date, p.event.startTime) : p.event.date)
          const refund = p.directRefundStatus ? REFUND_CHIP[p.directRefundStatus] : null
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
              {v.amount}: <strong data-afa-payee-amount>{formatINR(p.amount)}</strong>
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
            <div data-afa-direct-pay-disclosure style={muted}>{v.payDirectLine.replace('{name}', p.payeeBlock.name)}</div>
            {/* 12 Nov - the 15-day direct-pay standard term, from direct-pay-terms.ts. */}
            <div data-afa-direct-pay-refund-term style={muted}>{v.refundTermLine.replaceAll('{days}', String(DIRECT_PAY_FULL_REFUND_MIN_DAYS))}</div>
            {p.payerReference && <div style={muted}>{v.reference.replace('{ref}', p.payerReference)}</div>}
            {p.expiresAt && <div style={muted}>{v.expires.replace('{date}', formatDate(p.expiresAt, 'medium', locale))}</div>}
          </div>
          )
          return (
            <Card key={p.id} data-afa-direct-pay-performance={p.id} data-afa-direct-pay-role={iPay ? 'payer' : 'payee'} style={{ padding: 'var(--afa-space-4)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--afa-space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                  {p.event.title} · {side === 'ARTIST' ? p.orgName : p.artistName} · {formatDate(p.event.date, 'medium', locale)}
                </div>
                <span style={{ display: 'inline-flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
                  <span data-afa-direct-pay-chip={chip}>
                    <StatusPill tone={CHIP[chip].tone}>{v[CHIP[chip].label]}</StatusPill>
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

              {p.paidOnline && (
                // R4 - paid online into the payee's Razorpay account; "refunded in full" only after
                // refund.processed. A cancelled fee paid online: no automatic refund ("agree with the artist").
                <div data-afa-paid-online style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {p.onlineRefundStatus === 'PROCESSED'
                    ? v.paidOnlineRefunded.replace('{amount}', formatINR(p.amount))
                    : v.paidOnlineLine.replace('{amount}', formatINR(p.amount))}
                  {p.cancelledAt && p.compensationType === 'PAID' && !p.onlineRefundStatus && <> · {s.paidOnlineAgreeRefund}</>}
                </div>
              )}

              {chip === 'cancelled' && p.cancelledBy && p.cancelledAt && (
                <div data-afa-cancelled-by={p.cancelledBy} style={{ ...muted, marginTop: 'var(--afa-space-2)' }}>
                  {v.cancelledByLine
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
                </div>
              )}

              {waiting && iPay && payeeBlock}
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
                  {iPay && chip === 'awaitingPayment' && p.payOnline && (
                    <Button type="button" data-afa-pay-online-btn={p.payOnline.kind} disabled={busy === p.id} onClick={() => payOnline(p)}>
                      {(p.payOnline.kind === 'BUY_IN' ? s.payBuyInOnline : s.payArtistOnline).replace('{amount}', formatINR(p.payOnline.amountPaise / 100))}
                    </Button>
                  )}
                  {iPay && chip === 'awaitingPayment' && (
                    <>
                      <UtrField
                        id={p.id}
                        value={refs[p.id] ?? ''}
                        onChange={(val) => setRefs((r) => ({ ...r, [p.id]: val }))}
                        label={v.referenceLabel}
                        help={s.referenceHelp}
                        unusual={v.utrUnusual}
                      />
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
