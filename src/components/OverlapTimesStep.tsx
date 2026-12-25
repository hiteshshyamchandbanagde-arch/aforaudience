'use client'
// Batch 4 part B item 3 (25 Dec 2026) - the artist applies to a show that
// overlaps one they are already booked for: one step with that show's name
// and time and two time fields, always in the order of the evening ("I
// leave {earlier show} at", "I arrive at {later show} at"). Both shows are
// the artist's own, so both carry their names. Checked here and on the
// server (resolveOverlapTimes): leaving inside the earlier show, arriving
// inside the later one, not before leaving.
import { useState } from 'react'
import Button from '@/components/ui/Button'
import { eveningOrder, hhmmAmPm, resolveOverlapTimes, type OverlapTimesInput } from '@/lib/artist-overlap'
import { formatDate } from '@/lib/format-date'
import type { Dictionary } from '@/lib/i18n/translate'
import TimeAmPmHint from '@/components/TimeAmPmHint'

export type OverlapShowInfo = { title: string; date: string; startTime: string; endTime: string }
export type OverlapStepData = { newShow: OverlapShowInfo; shows: Array<OverlapShowInfo & { performanceId: string }> }

const ERR_KEY = {
  LEAVE_OUTSIDE_EARLIER: 'overlapErrLeave',
  ARRIVE_OUTSIDE_LATER: 'overlapErrArrive',
  ARRIVE_BEFORE_LEAVE: 'overlapErrOrder',
  INVALID_TIME: 'overlapErrMissing',
} as const

const inputStyle = {
  padding: 'var(--afa-space-2) var(--afa-space-3)',
  borderRadius: 'var(--afa-radius-sm)',
  border: '1px solid var(--afa-border-resting)',
  fontSize: 'var(--afa-text-ui)',
  background: 'var(--afa-surface-raised)',
  color: 'var(--afa-text-primary)',
  minHeight: '44px',
}

export default function OverlapTimesStep({
  data,
  a,
  locale,
  busy,
  onSend,
  onCancel,
}: {
  data: OverlapStepData
  a: Dictionary['artistDashboard']
  locale: string
  busy: boolean
  onSend: (times: OverlapTimesInput) => void
  onCancel: () => void
}) {
  const [times, setTimes] = useState<OverlapTimesInput>({})
  const [error, setError] = useState<string | null>(null)
  const ev = (s: OverlapShowInfo, id: string) => ({ id, date: s.date, startTime: s.startTime, endTime: s.endTime })

  const send = () => {
    for (const s of data.shows) {
      const t = times[s.performanceId] ?? { leave: '', arrive: '' }
      const r = resolveOverlapTimes(ev(s, s.performanceId), ev(data.newShow, 'new'), t)
      if ('error' in r) {
        const { earlier, later } = eveningOrder({ ...ev(s, s.performanceId), title: s.title }, { ...ev(data.newShow, 'new'), title: data.newShow.title })
        const show = r.error === 'LEAVE_OUTSIDE_EARLIER' ? earlier.title : later.title
        setError(a[ERR_KEY[r.error]].replace('{show}', show))
        return
      }
    }
    setError(null)
    onSend(times)
  }

  return (
    <div data-afa-overlap-step role="group" aria-labelledby="afa-overlap-title" style={{ border: '1px solid var(--afa-amber-border)', borderRadius: 'var(--afa-radius-md)', padding: 'var(--afa-space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-3)' }}>
      <p id="afa-overlap-title" style={{ margin: 0, fontWeight: 700, fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>{a.overlapTitle}</p>
      {data.shows.map((s) => {
        const booked = { ...ev(s, s.performanceId), title: s.title }
        const fresh = { ...ev(data.newShow, 'new'), title: data.newShow.title }
        const { earlier, later } = eveningOrder(booked, fresh)
        const t = times[s.performanceId] ?? { leave: '', arrive: '' }
        const set = (k: 'leave' | 'arrive', v: string) => setTimes((prev) => ({ ...prev, [s.performanceId]: { ...t, [k]: v } }))
        return (
          <div key={s.performanceId} data-afa-overlap-show={s.performanceId} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)' }}>
            <p data-afa-overlap-booked style={{ margin: 0, fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
              {s.title} · {formatDate(s.date, 'medium', locale)} · {hhmmAmPm(s.startTime)} – {hhmmAmPm(s.endTime)}
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-1)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
              {a.overlapLeave.replace('{show}', earlier.title)}
              <input type="time" data-afa-overlap-leave value={t.leave} onChange={(e) => set('leave', e.target.value)} style={inputStyle} />
              <TimeAmPmHint value={t.leave} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-1)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
              {a.overlapArrive.replace('{show}', later.title)}
              <input type="time" data-afa-overlap-arrive value={t.arrive} onChange={(e) => set('arrive', e.target.value)} style={inputStyle} />
              <TimeAmPmHint value={t.arrive} />
            </label>
            <p style={{ margin: 0, fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)' }}>{a.overlapTravel}</p>
            <p data-afa-overlap-ask-note style={{ margin: 0, fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)' }}>{a.overlapAskNote.replace('{show}', s.title)}</p>
          </div>
        )
      })}
      {error && (
        <p data-afa-overlap-error role="alert" style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-error)' }}>{error}</p>
      )}
      <div style={{ display: 'flex', gap: 'var(--afa-space-2)', flexWrap: 'wrap' }}>
        <Button variant="primary" size="sm" fullWidth={false} onClick={send} disabled={busy} data-afa-overlap-send>{a.overlapSend}</Button>
        <Button variant="outline-accent" size="sm" fullWidth={false} onClick={onCancel} data-afa-overlap-cancel>{a.overlapCancel}</Button>
      </div>
    </div>
  )
}
