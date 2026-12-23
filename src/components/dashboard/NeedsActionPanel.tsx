'use client'
// B5 (23 Dec 2026) - "Needs your action" at the top of every Overview.
// One line per item: what, which event, deadline, ONE button. Nearest
// deadline first (the API sorts, src/lib/needs-action.ts). A second,
// quieter list "Waiting on others". Empty: "You're all caught up."
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale } from '@/lib/i18n/translate'
import { formatDate } from '@/lib/format-date'
import { formatINR } from '@/lib/money-display'
import { BADGE_REFRESH_EVENT } from '@/lib/badge-refresh'
import { fillNeedsActionText, type NeedsActionItem, type NeedsActionResult } from '@/lib/needs-action'

export default function NeedsActionPanel() {
  const { t, locale } = useLocale()
  const n = t.needsAction
  const [data, setData] = useState<NeedsActionResult | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = () => {
      fetch('/api/needs-action', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (!cancelled && d) setData(d) })
        .catch(() => {})
    }
    load()
    window.addEventListener(BADGE_REFRESH_EVENT, load)
    return () => { cancelled = true; window.removeEventListener(BADGE_REFRESH_EVENT, load) }
  }, [])

  if (!data) return null

  const line = (i: NeedsActionItem) => fillNeedsActionText(n.items[i.kind].text, {
    amount: i.amount != null ? formatINR(i.amount) : '',
    event: i.eventTitle ?? '',
    count: i.count,
  })

  const row = (i: NeedsActionItem, quiet: boolean) => (
    <li
      key={i.key}
      data-afa-needs-action-item={i.kind}
      style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--afa-space-3)',
        padding: 'var(--afa-space-3) 0', borderTop: '1px solid var(--afa-tint-06)',
      }}
    >
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: quiet ? 500 : 600, color: 'var(--afa-text-primary)', opacity: quiet ? 0.7 : 1, overflowWrap: 'anywhere' }}>{line(i)}</p>
        {(i.eventTitle || i.deadline) && (
          <p style={{ margin: 'var(--afa-space-1) 0 0', fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.6, overflowWrap: 'anywhere' }}>
            {i.eventTitle}
            {i.eventTitle && i.deadline ? ' · ' : ''}
            {i.deadline ? <span data-afa-needs-action-deadline>{fillNeedsActionText(n.by, { deadline: formatDate(i.deadline, 'dateTime', locale) })}</span> : null}
          </p>
        )}
      </div>
      <Link
        href={i.href}
        data-afa-needs-action-button
        style={quiet
          ? { fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)', textDecoration: 'underline', whiteSpace: 'nowrap', padding: 'var(--afa-space-2) 0', minHeight: 44, display: 'inline-flex', alignItems: 'center' }
          : { fontSize: 'var(--afa-text-ui)', fontWeight: 700, color: 'var(--afa-surface-page)', background: 'var(--afa-amber)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-2) var(--afa-space-4)', textDecoration: 'none', whiteSpace: 'nowrap', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}
      >
        {n.items[i.kind].button}
      </Link>
    </li>
  )

  return (
    <section
      data-afa-needs-action
      aria-labelledby="afa-needs-action-title"
      style={{ maxWidth: 900, margin: '0 auto', padding: 'var(--afa-space-6) var(--afa-space-6) 0' }}
    >
      <div style={{ background: 'var(--afa-surface-raised)', border: '1px solid var(--afa-tint-06)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-4) var(--afa-space-5)' }}>
        <h2 id="afa-needs-action-title" style={{ margin: 0, fontSize: 'var(--afa-text-body-lg)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>
          {n.title}
          {data.count > 0 && <span data-afa-needs-action-count style={{ marginLeft: 'var(--afa-space-2)', color: 'var(--afa-amber)' }}>({data.count})</span>}
        </h2>
        {data.action.length === 0 ? (
          <p data-afa-needs-action-empty style={{ margin: 'var(--afa-space-2) 0 0', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.7 }}>{n.allCaughtUp}</p>
        ) : (
          <ul style={{ listStyle: 'none', margin: 'var(--afa-space-2) 0 0', padding: 0 }}>{data.action.map((i) => row(i, false))}</ul>
        )}
        {data.waiting.length > 0 && (
          <div data-afa-needs-action-waiting style={{ marginTop: 'var(--afa-space-4)' }}>
            <h3 style={{ margin: 0, fontSize: 'var(--afa-text-small)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--afa-text-primary)', opacity: 0.6 }}>{n.waitingTitle}</h3>
            <ul style={{ listStyle: 'none', margin: 'var(--afa-space-1) 0 0', padding: 0 }}>{data.waiting.map((i) => row(i, true))}</ul>
          </div>
        )}
      </div>
    </section>
  )
}
