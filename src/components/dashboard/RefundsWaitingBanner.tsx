'use client'

// R2 fix (22 Dec 2026) - organiser / venue owner banner while Razorpay
// OAuth refunds are owed (FAILED, e.g. the connected account's balance is
// below the refund). Hidden when nothing is FAILED or the flag is OFF
// (the API then returns count 0). The cron retries hourly.
import { useEffect, useState } from 'react'
import { useLocale } from '@/lib/i18n/translate'
import { formatINR } from '@/lib/money-display'

export const RAZORPAY_DASHBOARD_URL = 'https://dashboard.razorpay.com/app/dashboard'

export default function RefundsWaitingBanner({ scope }: { scope: 'organiser' | 'owner' }) {
  const { t: tr } = useLocale()
  const [summary, setSummary] = useState<{ count: number; paise: number } | null>(null)
  useEffect(() => {
    let alive = true
    fetch(`/api/refunds/pending?scope=${scope}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d && typeof d.count === 'number') setSummary(d) })
      .catch(() => {})
    return () => { alive = false }
  }, [scope])
  if (!summary || summary.count <= 0) return null
  const s = tr.organiserDashboard.refundsWaiting
  return (
    <div
      role="status"
      data-afa-refunds-waiting
      style={{
        border: '1px solid var(--afa-amber)',
        borderRadius: 'var(--afa-radius-md)',
        padding: 'var(--afa-space-3) var(--afa-space-4)',
        marginBottom: 'var(--afa-space-4)',
        background: 'var(--afa-surface-page)',
        color: 'var(--afa-text-primary)',
        fontSize: 'var(--afa-text-ui)',
      }}
    >
      <p style={{ margin: 0 }}>
        {s.body.replace('{amount}', formatINR(summary.paise / 100)).replace('{count}', String(summary.count))}
      </p>
      <a href={RAZORPAY_DASHBOARD_URL} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 'var(--afa-space-2)', color: 'var(--afa-amber)', fontWeight: 600 }}>
        {s.cta}
      </a>
    </div>
  )
}
