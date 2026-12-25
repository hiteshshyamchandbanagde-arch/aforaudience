'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useLocale } from '@/lib/i18n/translate'
import Button from '@/components/ui/Button'
import { formatClock, formatDate } from '@/lib/format-date'
import { eventCity } from '@/lib/event-city'

// GEN-2608-032 (session 3rd iteration): combines what were two separate
// hero cards (TonightNearYou + ArtistsNearYou) into one tabbed panel per
// Hitesh's direct request - "near you artist and event must be part of
// one panel". Full list per tab (not a trimmed stacked view) so neither
// category gets shortchanged just to fit both in one card height.
// TonightNearYou.tsx and ArtistsNearYou.tsx are left in the repo,
// unused - not deleted, same pattern as HeroRotator earlier this
// session, in case either standalone card is wanted again later.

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

interface NearbyArtist {
  id: string
  name: string
  avatar: string | null
  genre: string | null
  isSceneStatusHeadliner: boolean
  eventDate: string
  eventStartTime: string
  eventType: EventType
  city: string | null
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

function initials(name: string): string {
  return name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('')
}

export default function NearYouTabs() {
  const { t: tr, locale } = useLocale()
  const [tab, setTab] = useState<'events' | 'artists'>('events')

  const [events, setEvents] = useState<UpcomingEvent[] | null>(null)
  const [eventsCity, setEventsCity] = useState<string | null>(null)
  const [artists, setArtists] = useState<NearbyArtist[] | null>(null)
  const [artistsCity, setArtistsCity] = useState<string | null>(null)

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
        // Both endpoints have their own soonest-anywhere fallback for a
        // null city, so this is safe to swallow.
      }

      try {
        const res = await fetch(`/api/events/upcoming${city ? `?city=${encodeURIComponent(city)}` : ''}&limit=4`)
        if (!res.ok) throw new Error('failed')
        const data = await res.json()
        if (!cancelled) {
          setEvents(data.events || [])
          setEventsCity(data.matchedCity || null)
        }
      } catch {
        if (!cancelled) setEvents([])
      }

      try {
        const res = await fetch(`/api/artists/nearby${city ? `?city=${encodeURIComponent(city)}` : ''}&limit=4`)
        if (!res.ok) throw new Error('failed')
        const data = await res.json()
        if (!cancelled) {
          setArtists(data.artists || [])
          setArtistsCity(data.matchedCity || null)
        }
      } catch {
        if (!cancelled) setArtists([])
      }
    })()
    return () => { cancelled = true }
  }, [])

  const isEvents = tab === 'events'
  const loading = isEvents ? events === null : artists === null

  return (
    <div style={{ background: 'var(--afa-surface-inverse)', padding: '34px var(--afa-space-6)', borderRadius: 'var(--afa-radius-lg)', color: 'var(--afa-cream)', height: '100%', width: '100%', display: 'flex', flexDirection: 'column' }}>{/* token-ok(spacing-literal): 34px used under 10 times, no exact token (GEN-2609-107) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 'var(--afa-space-3)' }}>
        <h4 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-body)', margin: 0 }}>{tr.homePage.nearYouHeading}</h4>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-amber)', letterSpacing: '0.1em' }}>
          {isEvents ? tr.homePage.tonightRailLive : tr.homePage.artistsRailBadge}
        </span>
      </div>

      <div style={{ display: 'flex', gap: 'var(--afa-space-6px)', marginBottom: 'var(--afa-space-14px)', paddingBottom: 'var(--afa-space-3)', borderBottom: '1px solid var(--afa-border-resting)' }}>
        <Button
          variant="tab"
          size="sm"
          fullWidth={false}
          selected={isEvents}
          onClick={() => setTab('events')}
        >
          {tr.homePage.nearYouTabEvents}
        </Button>
        <Button
          variant="tab"
          size="sm"
          fullWidth={false}
          selected={!isEvents}
          onClick={() => setTab('artists')}
        >
          {tr.homePage.nearYouTabArtists}
        </Button>
      </div>

      {loading && (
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

      {isEvents && events !== null && events.length === 0 && (
        <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', lineHeight: 1.6 }}>{tr.homePage.tonightRailEmpty}</p>
      )}
      {!isEvents && artists !== null && artists.length === 0 && (
        <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', lineHeight: 1.6 }}>{tr.homePage.artistsRailEmpty}</p>
      )}

      {isEvents && events !== null && events.length > 0 && (
        <>
          {!eventsCity && (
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

      {!isEvents && artists !== null && artists.length > 0 && (
        <>
          {!artistsCity && (
            <p style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-3)', lineHeight: 1.5, fontStyle: 'italic' }}>
              {tr.homePage.artistsRailCityFallbackNote}
            </p>
          )}
          {artists.map((a) => (
            <Link
              key={a.id}
              href={`/artists/${a.id}`}
              style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-10px)', padding: '9px var(--afa-space-2)', margin: '0 calc(-1 * var(--afa-space-2))', borderRadius: 'var(--afa-radius-sm)', borderBottom: '1px solid var(--afa-tint-08)', textDecoration: 'none', color: 'inherit', transition: 'background 150ms ease' }} // token-ok(spacing-literal): 9px odd value, no exact token (GEN-2609-107)
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--afa-tint-04)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
            >
              {a.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.avatar} alt="" style={{ width: '26px', height: '26px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
              ) : (
                <div style={{ width: '26px', height: '26px', borderRadius: '50%', background: 'var(--afa-tint-12)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--afa-text-caption)', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
                  {initials(a.name)}
                </div>
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-ui)', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.name}</div>
                <div style={{ fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-secondary)', fontFamily: 'var(--font-sans)' }}>{TYPE_LABEL[a.eventType]}{a.genre ? ` · ${a.genre}` : ''}</div>
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-fill-solid)', textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                {formatEventDate(a.eventDate, a.eventStartTime, locale)}
              </div>
            </Link>
          ))}
        </>
      )}
    </div>
  )
}
