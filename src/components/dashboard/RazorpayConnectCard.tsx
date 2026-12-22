'use client'

// R1 / GEN-2612-014 (22 Dec 2026) - Payouts page status card for "Connect
// Razorpay" (OAuth). Only rendered when FLAG_RAZORPAY_CONNECT is ON (the page
// reads /api/razorpay/oauth/status). Three states: not connected -> Connect;
// connected -> account id + mode + Disconnect (confirm dialog); needs
// reconnect -> orange Reconnect. Connect / Reconnect are plain navigations to
// /api/razorpay/oauth/start, which redirects to Razorpay.
import { useState } from 'react'
import Button from '@/components/ui/Button'
import { useConfirm } from '@/components/ConfirmDialog'
import { useToast } from '@/components/Toast'
import { useLocale } from '@/lib/i18n/translate'

export type RazorpayConnection = { status: 'NOT_CONNECTED' | 'CONNECTED' | 'NEEDS_RECONNECT'; accountId: string | null; mode: 'test' | 'live' }

// R3 / GEN-2612-024 - role 'venue' = the venue owner's card (venue settings):
// same states, `?as=venue` on start / disconnect, venue-hire wording.
export default function RazorpayConnectCard({ connection, onChange, role = 'organiser' }: { connection: RazorpayConnection; onChange: (c: RazorpayConnection) => void; role?: 'organiser' | 'venue' | 'artist' }) {
  const { t } = useLocale()
  const base = t.organiserDashboard.payouts
  const v = t.venueDirectPay
  const pd = t.performanceDirectPay
  // R4 / GEN-2612-025 - role 'artist' = the artist's card (artist settings), `?as=artist`.
  const o = role === 'venue'
    ? { ...base, rzpConnectBody: v.rzpVenueConnectBody, rzpDisconnectBody: v.rzpVenueDisconnectBody, rzpReconnectBody: v.rzpVenueReconnectBody }
    : role === 'artist'
      ? { ...base, rzpConnectBody: pd.rzpArtistConnectBody, rzpDisconnectBody: pd.rzpArtistDisconnectBody, rzpReconnectBody: pd.rzpArtistReconnectBody }
      : base
  const q = role === 'organiser' ? '' : `?as=${role}`
  const START = `/api/razorpay/oauth/start${q}`
  const confirm = useConfirm()
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)

  const card: React.CSSProperties = { background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', border: '1px solid var(--afa-tint-08)', marginBottom: 'var(--afa-space-5)' }
  const body: React.CSSProperties = { fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.75, lineHeight: 1.6, marginBottom: 'var(--afa-space-5)' }
  const heading: React.CSSProperties = { fontSize: 'var(--afa-text-body-lg)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-2)' }

  const disconnect = async () => {
    const ok = await confirm({ title: o.rzpDisconnectTitle, body: o.rzpDisconnectBody, confirmLabel: o.rzpDisconnect, destructive: true })
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`/api/razorpay/oauth/disconnect${q}`, { method: 'POST' })
      if (!res.ok) throw new Error()
      onChange(await res.json())
      showToast(o.rzpDisconnected, 'success')
    } catch {
      showToast(o.rzpDisconnectFailed, 'error')
    } finally {
      setBusy(false)
    }
  }

  if (connection.status === 'CONNECTED') {
    const mode = connection.mode === 'live' ? o.rzpModeLive : o.rzpModeTest
    return (
      <div style={card} data-testid="rzp-connect-card" data-role={role} data-state="connected">
        <p style={{ ...heading, color: 'var(--afa-sage-bright)' }} data-testid="rzp-connected-line">
          {o.rzpConnectedLine.replace('{account}', connection.accountId ?? '').replace('{mode}', mode)}
        </p>
        <p style={body}>{o.rzpConnectBody}</p>
        <Button variant="outline-error" size="lg" fullWidth={false} onClick={disconnect} disabled={busy}>
          {o.rzpDisconnect}
        </Button>
      </div>
    )
  }

  if (connection.status === 'NEEDS_RECONNECT') {
    return (
      <div style={{ ...card, border: '1px solid var(--afa-orange-dark)' }} data-testid="rzp-connect-card" data-role={role} data-state="needs-reconnect">
        <p style={{ ...heading, color: 'var(--afa-orange-dark)' }}>{o.rzpReconnectTitle}</p>
        <p style={body}>{o.rzpReconnectBody}</p>
        <Button variant="primary" size="lg" fullWidth={false} onClick={() => { window.location.href = START }}>
          {o.rzpReconnect}
        </Button>
      </div>
    )
  }

  return (
    <div style={card} data-testid="rzp-connect-card" data-role={role} data-state="not-connected">
      <p style={heading}>{o.rzpConnectTitle}</p>
      <p style={body}>{o.rzpConnectBody}</p>
      <Button variant="primary" size="lg" fullWidth={false} onClick={() => { window.location.href = START }}>
        {o.rzpConnect}
      </Button>
    </div>
  )
}
