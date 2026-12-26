'use client'
// Batch 4 part B item 4 (25 Dec 2026) - on the already-booked show's page
// (A): artists booked here who ask to play another show at the same time.
// Each: the artist's name, the shared timeline, "Answer by {time}", Approve
// and Decline. After a yes both times stay here, so A can plan the running
// order. Answers go to PATCH /api/artist-overlap/[id].
import { useState } from 'react'
import Button from '@/components/ui/Button'
import OverlapTimeline from '@/components/OverlapTimeline'
import { formatAmPm, type TimelineView } from '@/lib/artist-overlap'
import { formatDate } from '@/lib/format-date'
import type { Dictionary } from '@/lib/i18n/translate'

export type OverlapItem = {
  requestId: string | null
  artistId: string
  artistName: string
  status: string
  expiresAt: string
  sameOrganiser: boolean
  /** Null for NEEDS_TIMES (B2): no times yet, only the other show's time and area. */
  timeline: TimelineView | null
  otherShow?: { start: string; end: string; area: string }
}

export default function OverlapRequestsPanel({
  items,
  a,
  locale,
  onAnswered,
  onError,
}: {
  items: OverlapItem[]
  a: Dictionary['artistDashboard']
  locale: string
  onAnswered: () => void
  onError: (message: string) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const shown = items.filter((i) => i.status === 'PENDING' || i.status === 'APPROVED')
  if (shown.length === 0) return null

  const answer = async (id: string, decision: 'APPROVE' | 'DECLINE') => {
    setBusy(id)
    try {
      const res = await fetch(`/api/artist-overlap/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision }) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || a.overlapAnswerFailed)
      }
      onAnswered()
    } catch (err: any) {
      onError(err.message || a.overlapAnswerFailed)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div id="overlap-requests" data-afa-overlap-requests style={{ scrollMarginTop: 'var(--afa-space-64px)', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-3)', marginBottom: 'var(--afa-space-5)' }}>
      {shown.map((i) => (
        <div
          key={i.requestId ?? i.artistId}
          data-afa-overlap-request={i.status}
          style={{ background: 'var(--afa-amber-wash)', border: '1px solid var(--afa-amber-border)', borderRadius: 'var(--afa-radius-md)', padding: 'var(--afa-space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)' }}
        >
          <p style={{ margin: 0, fontWeight: 700, fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', overflowWrap: 'anywhere' }}>{a.overlapAskTitle.replace('{artist}', i.artistName)}</p>
          {i.timeline && <OverlapTimeline timeline={i.timeline} a={a} />}
          {i.status === 'PENDING' && i.requestId ? (
            <>
              <p data-afa-overlap-answer-by style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                {a.overlapAnswerBy.replace('{time}', `${formatAmPm(i.expiresAt)}, ${formatDate(i.expiresAt, 'medium', locale)}`)}
              </p>
              <div style={{ display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
                <Button variant="success" size="sm" fullWidth={false} data-afa-overlap-approve disabled={busy === i.requestId} onClick={() => answer(i.requestId!, 'APPROVE')}>{a.overlapApprove}</Button>
                <Button variant="outline-error" size="sm" fullWidth={false} data-afa-overlap-decline disabled={busy === i.requestId} onClick={() => answer(i.requestId!, 'DECLINE')}>{a.overlapDecline}</Button>
              </div>
            </>
          ) : (
            <p data-afa-overlap-approved style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>{a.overlapYouApproved}</p>
          )}
        </div>
      ))}
    </div>
  )
}
