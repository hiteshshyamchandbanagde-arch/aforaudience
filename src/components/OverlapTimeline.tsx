'use client'
// Batch 4 part B items 4 and 5 (25 Dec 2026) - the shared timeline, the
// same for both organisers: "Show 1: 6:00 pm to 8:00 pm, Kothrud. Leaves at
// 7:45 pm. Arrives at 8:15 pm. Show 2: 7:00 pm to 9:00 pm, Baner." The
// viewer's own show carries its name and "your show"; the other one only
// time and area (the API never sends its name). Every time is am/pm.
import { formatAmPm, type TimelineView } from '@/lib/artist-overlap'
import type { Dictionary } from '@/lib/i18n/translate'

export function timelineLines(t: TimelineView, a: Dictionary['artistDashboard']): string[] {
  const show = (s: TimelineView['shows'][number]) =>
    (s.mine && s.title ? a.overlapShowMine.replace('{title}', s.title) : a.overlapShow)
      .replace('{n}', String(s.n))
      .replace('{start}', formatAmPm(s.start))
      .replace('{end}', formatAmPm(s.end))
      .replace('{area}', s.area ? `, ${s.area}` : '')
  return [show(t.shows[0]), a.overlapLeaves.replace('{time}', formatAmPm(t.leaveAt)), a.overlapArrives.replace('{time}', formatAmPm(t.arriveAt)), show(t.shows[1])]
}

export default function OverlapTimeline({ timeline, a }: { timeline: TimelineView; a: Dictionary['artistDashboard'] }) {
  const lines = timelineLines(timeline, a)
  return (
    <ol data-afa-overlap-timeline style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-1)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>
      {lines.map((l, i) => (
        <li key={i} style={{ fontWeight: i === 0 || i === 3 ? 600 : 400, paddingLeft: i === 1 || i === 2 ? 'var(--afa-space-3)' : 0 }}>{l}</li>
      ))}
    </ol>
  )
}
