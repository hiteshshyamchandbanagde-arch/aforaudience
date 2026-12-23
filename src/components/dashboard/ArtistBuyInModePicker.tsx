'use client'
// B5 (23 Dec 2026) - "How will artists pay the buy-in?" under Artist
// Payment Terms on Create and Edit Event, shown only for a Buy-in.
// Online (recommended; the default on Create when the organiser has
// Razorpay connected) / At the venue / Either. Without a connection Online
// is disabled with a link to connect. The server (resolveArtistPaymentMode)
// is the real enforcement. Never changes how the audience pays.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale } from '@/lib/i18n/translate'
import { defaultArtistPaymentMode, type ArtistPaymentMode } from '@/lib/artist-payment-mode'

export default function ArtistBuyInModePicker({
  value,
  onChange,
  applyDefault = false,
}: {
  value: ArtistPaymentMode | null
  onChange: (v: ArtistPaymentMode) => void
  /** Create Event: pick the default once the connection is known. */
  applyDefault?: boolean
}) {
  const { t } = useLocale()
  const m = t.artistPayMode
  // null = loading; the status route answers { enabled: false } while the flag is OFF.
  const [connected, setConnected] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/razorpay/oauth/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setConnected(!!d && d.enabled === true && d.status === 'CONNECTED') })
      .catch(() => { if (!cancelled) setConnected(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (connected === null) return
    if (applyDefault && value === null) onChange(defaultArtistPaymentMode(connected))
    // Online chosen but no connection (e.g. disconnected since): move off it.
    if (value === 'ONLINE' && !connected) onChange('AT_VENUE')
  }, [connected, applyDefault, value, onChange])

  const hint = { fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.7, margin: 'var(--afa-space-1) 0 0' }
  const option = (v: ArtistPaymentMode, label: string, disabled = false) => (
    <label
      key={v}
      style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-2)', minHeight: 44, fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: disabled ? 0.5 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }}
    >
      <input
        type="radio"
        name="artistPaymentMode"
        value={v}
        data-testid={`artist-pay-mode-${v.toLowerCase().replace('_', '-')}`}
        checked={value === v}
        disabled={disabled}
        onChange={() => onChange(v)}
      />
      {label}
    </label>
  )

  return (
    <fieldset data-afa-artist-pay-mode style={{ border: 0, padding: 0, margin: 'var(--afa-space-3) 0 0' }}>
      <legend style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-1)' }}>{m.question}</legend>
      {option('ONLINE', m.online, connected !== true)}
      {option('AT_VENUE', m.atVenue)}
      {option('EITHER', m.either)}
      {connected === false && (
        <p data-testid="artist-pay-mode-needs-connect" style={hint}>
          {m.needsConnect}{' '}
          <Link href="/dashboard/organiser/payouts" style={{ color: 'var(--afa-text-primary)', fontWeight: 600, textDecoration: 'underline' }}>{m.connectLink}</Link>
        </p>
      )}
    </fieldset>
  )
}
