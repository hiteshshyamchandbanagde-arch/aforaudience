'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useLocale } from '@/lib/i18n/translate'
import { formatClock, formatDate } from '@/lib/format-date'
import { eventCity } from '@/lib/event-city'

// The dark "tonight, near you" rail for the Editorial Split homepage
// hero (resumes BUG-2607-036 + FEAT-2607-028, FEAT-2608-030). Fetches
// the visitor's resolved location the same way LocationChip does (GET
// /api/user/location - profile > cookie > IP-geo detection), then the
// next few upcoming events near that city via /api/events/upcoming.
// Falls back to "soonest anywhere" if there's nothing near the visitor
// yet, rather than showing an empty rail - see the API route comment
// for why.

type EventType = 'OPEN_MIC' | 'STAND_UP' | 'POETRY' | 'THEATER' | 'LINEUP'

interface UpcomingEvent {
  id: string
  title: string
  type: EventType
  date: string
  startTime: string
  venue: { name: string; city: string } | null
  city?: string | null
}

const TYPE_LABEL: Record<EventType, string> = {
  OPEN_MIC: 'Open Mic',
  STAND_UP: 'Stand-Up',
  POETRY: 'Poetry',
  THEATER: 'Theater',
  LINEUP: 'Lineup',
}

function formatEventDate(iso: string, startTime: string, locale: string): string {
  const d = new Date(iso)
  const today = new Date()
  const isToday = d.toDateString() === today.toDateString()
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const isTomorrow = d.toDateString() === tomorrow.toDateString()
  const dayLabel = isToday ? 'Today' : isTomorrow ? 'Tomorrow' : formatDate(d, 'withWeekday', locale)
  return `${dayLabel} · ${formatClock(startTime)}`
}

export default function TonightNearYou() {
  const { t: tr, locale } = useLocale()
  const [events, setEvents] = useState<UpcomingEvent[] | null>(null)
  const [matchedCity, setMatchedCity] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let city: string | null = null
      try {
        const locRes = await fetch('/api/user/location')
        if (locRes.ok) {
          const locData = await locRes.json()
          city = locData?.city || null
        }
      } catch {
        // Location unresolved - the upcoming-events endpoint handles a
        // null city with its own soonest-anywhere fallback, so this is
        // safe to swallow rather than surface to the visitor.
      }

      try {
        const res = await fetch(`/api/events/upcoming${city ? `?city=${encodeURIComponent(city)}` : ''}&limit=4`)
        if (!res.ok) throw new Error('failed')
        const data = await res.json()
        if (!cancelled) {
          setEvents(data.events || [])
          setMatchedCity(data.matchedCity || null)
        }
      } catch {
        if (!cancelled) setEvents([])
      }
    })()
    return () => { cancelled = true }
  }, [])

  return (
    <div style={{ background: 'var(--afa-surface-inverse)', padding: '34px var(--afa-space-6)', borderRadius: 'var(--afa-radius-lg)', color: 'var(--afa-cream)', height: '100%', width: '100%', display: 'flex', flexDirection: 'column' }}>{/* token-ok(spacing-literal): 34px used under 10 times, no exact token (GEN-2609-107) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 'var(--afa-space-4)', paddingBottom: 'var(--afa-space-3)', borderBottom: '1px solid var(--afa-border-resting)' }}>
        <h4 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-body)', margin: 0 }}>{tr.homePage.tonightRailHeading}</h4>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-amber)', letterSpacing: '0.1em' }}>{tr.homePage.tonightRailLive}</span>
      </div>

      {events === null && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              style={{
                height: '38px',
                borderRadius: 'var(--afa-radius-sm)',
                background: 'linear-gradient(90deg, var(--afa-tint-04) 0%, var(--afa-tint-12) 50%, var(--afa-tint-04) 100%)',
                backgroundSize: '200% 100%',
                animation: 'railShimmer 1.6s ease-in-out infinite',
                animationDelay: `${i * 120}ms`,
              }}
            />
          ))}
          <style>{`@keyframes railShimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }`}</style>
        </div>
      )}

      {events !== null && events.length === 0 && (
        <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', lineHeight: 1.6 }}>{tr.homePage.tonightRailEmpty}</p>
      )}

      {events !== null && events.length > 0 && (
        <>
          {!matchedCity && (
            <p style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-3)', lineHeight: 1.5, fontStyle: 'italic' }}>
              {tr.homePage.tonightRailCityFallbackNote}
            </p>
          )}
          {events.map((ev) => (
            <Link
              key={ev.id}
              href={`/events/${ev.id}`}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--afa-space-10px)', padding: '11px var(--afa-space-2)', margin: '0 calc(-1 * var(--afa-space-2))', borderRadius: 'var(--afa-radius-sm)', borderBottom: '1px solid var(--afa-tint-08)', textDecoration: 'none', color: 'inherit', transition: 'background 150ms ease' }} // token-ok(spacing-literal): 11px odd value, no exact token (GEN-2609-107)
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--afa-tint-04)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-ui)', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ev.title}</div>
                <div style={{ fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-secondary)', fontFamily: 'var(--font-sans)' }}>{TYPE_LABEL[ev.type]}{eventCity(ev) ? ` · ${eventCity(ev)}` : ''}</div>
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-fill-solid)', textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                {formatEventDate(ev.date, ev.startTime, locale)}
              </div>
            </Link>
          ))}
        </>
      )}
    </div>
  )
}
