'use client'

// GEN-2612-022 - organiser Sales: "Awaiting your confirmation" for a
// UPI_DIRECT event. Each row: name, seats, ₹, UTR, with "Confirm payment
// received" / "Not received" (both through the shared confirm dialog).
// Renders nothing when the list is empty (always empty while the
// AUDIENCE_UPI flag is OFF - see GET /api/events/[id]/upi-awaiting).

import { useCallback, useEffect, useState } from 'react'
import Button from '@/components/ui/Button'
import { useConfirm } from '@/components/ConfirmDialog'
import { useLocale } from '@/lib/i18n/translate'

type Row = { id: string; name: string; seats: number; amount: number; utr: string | null }

function fill(s: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce((out, [k, v]) => out.split(`{${k}}`).join(v), s)
}

export default function AudienceUpiAwaiting({ eventId, onChanged }: { eventId: string; onChanged?: () => void }) {
  const { t } = useLocale()
  const u = t.audienceUpi
  const confirm = useConfirm()
  const [rows, setRows] = useState<Row[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/events/${eventId}/upi-awaiting`, { cache: 'no-store' }).catch(() => null)
    if (!res || !res.ok) return
    const data = await res.json().catch(() => null)
    setRows(Array.isArray(data?.awaiting) ? data.awaiting : [])
  }, [eventId])

  useEffect(() => { load() }, [load])

  async function act(r: Row, action: 'confirmReceived' | 'notReceived') {
    const vars = { amount: r.amount.toLocaleString('en-IN'), name: r.name, utr: r.utr || '' }
    const ok = await confirm(
      action === 'confirmReceived'
        ? { title: fill(u.confirmReceivedTitle, vars), body: fill(u.confirmReceivedBody, vars), confirmLabel: u.confirmReceived }
        : { title: fill(u.notReceivedTitle, vars), body: fill(u.notReceivedBody, vars), confirmLabel: u.notReceived, destructive: true }
    )
    if (!ok) return
    setBusyId(r.id)
    setError(null)
    try {
      const res = await fetch(`/api/bookings/${r.id}/upi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data?.error || u.genericError)
      }
      await load()
      onChanged?.()
    } finally {
      setBusyId(null)
    }
  }

  if (rows.length === 0) return null
  return (
    <section
      data-testid="audience-upi-awaiting"
      style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-06)' }}
    >
      <h2 style={{ fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>{u.awaitingTitle}</h2>
      {error && <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-error-bright)', marginBottom: 'var(--afa-space-3)' }}>{error}</p>}
      {rows.map((r) => (
        <div key={r.id} data-testid="audience-upi-awaiting-row" style={{ padding: 'var(--afa-space-3) 0', borderTop: '1px solid var(--afa-tint-06)' }}>
          <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-2)' }}>
            {fill(u.awaitingLine, {
              name: r.name,
              seats: `${r.seats} ${r.seats === 1 ? t.eventDetailPage.seatSingular : t.eventDetailPage.seatPlural}`,
              amount: r.amount.toLocaleString('en-IN'),
              utr: r.utr || '',
            })}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
            <Button variant="success" fullWidth={false} disabled={busyId === r.id} onClick={() => act(r, 'confirmReceived')}>{u.confirmReceived}</Button>
            <Button variant="outline-error" fullWidth={false} disabled={busyId === r.id} onClick={() => act(r, 'notReceived')}>{u.notReceived}</Button>
          </div>
        </div>
      ))}
    </section>
  )
}
