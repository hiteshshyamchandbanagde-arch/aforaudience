'use client'

// BUG-2612-019 part B - the payee's half of a direct-pay card (venue owner for
// venue bookings, organiser for buy-ins, artist for fees). The payee is
// deciding "did the money reach me?", so the card leads with the amount, who
// paid and when, and the UPI reference (UTR) with Copy - the one number they
// can check in their bank app. Their own UPI ID + QR move to a collapsed
// "Your payment details" below the actions (rendered by the parent).
// Design tokens only.

import { useState } from 'react'
import { Button } from '@/components/dashboard/VenuePortalUI'
import { formatDate } from '@/lib/format-date'
import { formatINR } from '@/lib/money-display'
import type { Dictionary } from '@/lib/i18n/translate'
import type { LocaleId } from '@/lib/i18n/locales'

export default function DirectPayPayeeProof({
  v,
  locale,
  amount,
  payerName,
  marked,
  paidMarkedAt,
  reference,
  cashOnly = false,
}: {
  v: Dictionary['venueDirectPay']
  locale: LocaleId
  amount: number
  payerName: string
  marked: boolean
  paidMarkedAt?: string | null
  reference: string | null
  /** BUG-2612-036 - payee has no UPI ID: the payment was cash, so no UTR / bank-check lines. */
  cashOnly?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const muted = { fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' } as const
  const box = {
    marginTop: 'var(--afa-space-3)',
    padding: 'var(--afa-space-3)',
    borderRadius: 'var(--afa-radius-md)',
    border: '1px solid var(--afa-tint-08)',
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--afa-space-2)',
  } as const

  if (!marked) {
    return (
      <div data-afa-payee-proof="waiting" style={box}>
        <div style={{ color: 'var(--afa-text-primary)' }}>
          {v.amount}: <strong data-afa-payee-amount>{formatINR(amount)}</strong>
        </div>
        <div data-afa-payee-waiting style={muted}>{v.waitingForPayer.replace('{payer}', payerName)}</div>
      </div>
    )
  }

  const utr = reference?.trim() || null
  const copy = async () => {
    if (!utr) return
    try {
      await navigator.clipboard.writeText(utr)
      setCopied(true)
    } catch {
      // Clipboard blocked: the reference is on screen to copy by hand.
    }
  }

  return (
    <div data-afa-payee-proof="marked" style={box}>
      <div data-afa-payee-paid-line style={{ color: 'var(--afa-text-primary)' }}>
        <strong>{v.amountFromPayer.replace('{amount}', formatINR(amount)).replace('{payer}', payerName)}</strong>
        {paidMarkedAt && <> · {v.markedPaidAt.replace('{date}', formatDate(paidMarkedAt, 'dateTime', locale))}</>}
      </div>
      {cashOnly && !utr ? (
        <div data-afa-payee-cash-paid style={muted}>{v.markedPaidCash}</div>
      ) : utr ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
          <span style={muted}>{v.utrLabel}:</span>
          <code
            data-afa-payee-utr
            style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-subheading)', fontWeight: 600, color: 'var(--afa-text-primary)', wordBreak: 'break-all' }}
          >
            {utr}
          </code>
          <Button variant="outline" type="button" data-afa-payee-utr-copy onClick={copy}>
            {copied ? v.copied : v.copy}
          </Button>
        </div>
      ) : (
        <div data-afa-payee-no-utr style={muted}>{v.noReference}</div>
      )}
      {!(cashOnly && !utr) && <div data-afa-payee-check-help style={muted}>{v.checkUtrHelp}</div>}
    </div>
  )
}
