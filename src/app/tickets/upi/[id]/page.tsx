'use client'

// GEN-2612-022 - audience "Pay by UPI (you confirm)": the organiser's UPI ID
// + a UPI QR (upi://pay link rendered with the existing qrcode lib), a "Pay
// in your UPI app" deep link, then the 12-digit UTR + "I've paid" (confirm
// dialog). After that it shows "Waiting for {organiser} to confirm". The
// ticket is issued only when the organiser confirms (My Tickets).
// AforAudience never holds the money.

import { use, useCallback, useEffect, useState } from 'react'
import QRCode from 'qrcode'
import SiteNav from '@/components/SiteNav'
import BrandLoader from '@/components/BrandLoader'
import Button from '@/components/ui/Button'
import { ErrorBanner } from '@/components/ErrorBanner'
import { useConfirm } from '@/components/ConfirmDialog'
import { useLocale } from '@/lib/i18n/translate'
import { parseUtr, upiPayUri, type AudienceUpiState } from '@/lib/audience-upi'

type PayInfo = {
  id: string
  ref: string
  state: AudienceUpiState
  amount: number
  expiresAt: string | null
  utr: string | null
  event: { id: string; title: string }
  organiser: { name: string; upiId: string }
}

function fill(s: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce((out, [k, v]) => out.split(`{${k}}`).join(v), s)
}

export default function AudienceUpiPayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { t } = useLocale()
  const u = t.audienceUpi
  const confirm = useConfirm()
  const [info, setInfo] = useState<PayInfo | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [utr, setUtr] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/bookings/${id}/upi`, { cache: 'no-store' })
    if (!res.ok) {
      setLoadError(u.genericError)
      return
    }
    setInfo(await res.json())
  }, [id, u.genericError])

  useEffect(() => { load() }, [load])

  const uri = info && info.organiser.upiId
    ? upiPayUri({ pa: info.organiser.upiId, pn: info.organiser.name || 'Organiser', am: info.amount, tn: info.ref })
    : null

  useEffect(() => {
    if (!uri) return
    let cancelled = false
    QRCode.toDataURL(uri, { margin: 1, width: 440 }).then((url) => { if (!cancelled) setQr(url) })
    return () => { cancelled = true }
  }, [uri])

  async function markPaid() {
    if (!info) return
    const parsed = parseUtr(utr)
    if (!parsed.ok) {
      setError(u.utrInvalid)
      return
    }
    const amount = info.amount.toLocaleString('en-IN')
    const ok = await confirm({
      title: fill(u.iPaidConfirmTitle, { amount, organiser: info.organiser.name }),
      body: fill(u.iPaidConfirmBody, { organiser: info.organiser.name }),
      confirmLabel: u.iPaid,
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/bookings/${id}/upi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'markPaid', utr: parsed.value }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) setError(data?.error || u.genericError)
      await load()
    } finally {
      setBusy(false)
    }
  }

  const card: React.CSSProperties = {
    background: 'var(--afa-surface-raised)',
    borderRadius: 'var(--afa-radius-xl)',
    padding: 'var(--afa-space-5)',
    maxWidth: '480px',
    margin: '0 auto',
    color: 'var(--afa-text-primary)',
  }
  const note: React.CSSProperties = { fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', lineHeight: 1.5, marginTop: 'var(--afa-space-3)' }

  if (loadError) return (<><SiteNav /><main style={{ padding: 'var(--afa-space-6) var(--afa-space-4)' }}><ErrorBanner>{loadError}</ErrorBanner></main></>)
  if (!info) return (<><SiteNav /><BrandLoader /></>)

  const org = info.organiser.name
  return (
    <>
      <SiteNav />
      <main style={{ padding: 'var(--afa-space-6) var(--afa-space-4)' }}>
        <div style={card} data-testid="audience-upi-pay" data-state={info.state}>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 700, marginBottom: 'var(--afa-space-2)' }}>
            {fill(u.payTitle, { organiser: org })}
          </h1>
          <p style={{ fontSize: 'var(--afa-text-body)', marginBottom: 'var(--afa-space-4)' }}>{info.event.title}</p>

          {info.state === 'AWAITING_PAYMENT' && (
            <>
              <p style={{ fontSize: 'var(--afa-text-lead)', fontWeight: 700 }}>{fill(u.amountLine, { amount: info.amount.toLocaleString('en-IN') })}</p>
              <p style={{ fontSize: 'var(--afa-text-body)', marginTop: 'var(--afa-space-2)' }} data-testid="audience-upi-id">
                {fill(u.upiIdLine, { upiId: info.organiser.upiId })}
              </p>
              {qr && (
                <figure style={{ margin: 'var(--afa-space-4) 0', textAlign: 'center' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qr} alt={u.scanQr} width={220} height={220} style={{ display: 'inline-block', background: 'var(--afa-surface-base)', borderRadius: 'var(--afa-radius-sm)' }} />
                  <figcaption style={note}>{u.scanQr}</figcaption>
                </figure>
              )}
              {uri && (
                <div style={{ marginBottom: 'var(--afa-space-4)' }}>
                  <Button variant="outline" href={uri}>{u.openUpiApp}</Button>
                </div>
              )}
              <p style={note}>{u.holdNote}</p>
              <label style={{ display: 'block', fontSize: 'var(--afa-text-ui)', fontWeight: 600, marginTop: 'var(--afa-space-4)', marginBottom: 'var(--afa-space-2)' }} htmlFor="upi-utr">
                {u.utrLabel}
              </label>
              <input
                id="upi-utr"
                data-testid="audience-upi-utr"
                inputMode="numeric"
                autoComplete="off"
                maxLength={16}
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                style={{ width: '100%', padding: 'var(--afa-space-10px)', fontSize: 'var(--afa-text-body)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-tint-08)', background: 'var(--afa-surface-base)', color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-3)' }}
              />
              {error && <ErrorBanner style={{ marginBottom: 'var(--afa-space-3)' }}>{error}</ErrorBanner>}
              <Button variant="primary" onClick={markPaid} disabled={busy} data-testid="audience-upi-mark-paid">{u.iPaid}</Button>
            </>
          )}
          {info.state === 'PAID_MARKED' && <p data-testid="audience-upi-waiting">{fill(u.waiting, { organiser: org })}</p>}
          {info.state === 'CONFIRMED' && <p>{u.confirmed}</p>}
          {info.state === 'EXPIRED' && <p>{u.expired}</p>}
          {info.state === 'CANCELLED' && <p>{fill(u.cancelled, { organiser: org })}</p>}

          <p style={note}>{u.noCollect}</p>
          <div style={{ marginTop: 'var(--afa-space-4)' }}>
            <Button variant="text-link" href="/tickets">{u.viewTickets}</Button>
          </div>
        </div>
      </main>
    </>
  )
}
