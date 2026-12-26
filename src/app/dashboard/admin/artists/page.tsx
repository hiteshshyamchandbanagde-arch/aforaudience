'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import SiteNav from '@/components/SiteNav'
import DashboardShell from '@/components/DashboardShell'
import BackLink from '@/components/BackLink'
import BrandLoader from '@/components/BrandLoader'
import { useToast } from '@/components/Toast'
import { useConfirm } from '@/components/ConfirmDialog'
import SearchInputBox from '@/components/SearchInputBox'
import Button from '@/components/ui/Button'
import { PageTitle } from '@/components/dashboard/PageTitle'
import { Icon, INLINE_ICON_STYLE } from '@/components/Icon'
import type { ReactNode } from 'react'
import { guardSignIn } from '@/lib/sign-in-guard'

// /dashboard/admin/artists — session 56, Hitesh's request: a roster view
// with the real signals needed to make Featured/Headliner calls (gigs
// performed, Hype Score, time in scene, organiser avg rating, etc.) rather
// than checking each artist's profile individually or querying the DB
// directly. Featured is fully automatic (see src/lib/scene-status.ts);
// Headliner is the only admin action here, deliberately manual/earned, not
// formula-driven. Poll result (Audience Choice, §6) isn't built yet (step
// 9 of the reputation epic) - omitted until that lands.

interface ArtistRow {
  id: string
  name: string
  avatar: string | null
  sceneStatus: 'NEW_EMERGING' | 'RISING' | 'FEATURED' | 'HEADLINER'
  gigsPerformed: number
  firstGigDate: string | null
  hypeScore: number | null
  hypeScoreShowsUsed: number
  organiserAvgRating: number | null
  organiserRatingCount: number
  verifiedAttendees: number
  repeatAttendees: number
  featuredOrganiserCount: number
  featuredVouchThreshold: number
  isSceneStatusHeadliner: boolean
  headlinerNote: string | null
}

type SortKey = 'name' | 'gigsPerformed' | 'hypeScore' | 'firstGigDate' | 'organiserAvgRating' | 'verifiedAttendees' | 'featuredOrganiserCount'

const TIER_STYLE: Record<string, { label: string; bg: string; color: string }> = {
  NEW_EMERGING: { label: 'New / Emerging', bg: 'var(--afa-tint-06)', color: 'var(--afa-text-secondary)' },
  RISING: { label: 'Rising', bg: 'var(--afa-success-tint)', color: 'var(--afa-green-deep)' },
  FEATURED: { label: 'Featured', bg: 'var(--afa-amber-tint)', color: 'var(--afa-amber)' },
  HEADLINER: { label: '★ Headliner', bg: 'var(--afa-amber)', color: 'var(--afa-on-fill-solid)' },
}

function timeInScene(firstGigDate: string | null): string {
  if (!firstGigDate) return 'No shows yet'
  const months = Math.floor((Date.now() - new Date(firstGigDate).getTime()) / (1000 * 60 * 60 * 24 * 30.44))
  if (months < 1) return 'Under a month'
  if (months < 12) return `${months} month${months === 1 ? '' : 's'}`
  const years = Math.floor(months / 12)
  const remMonths = months % 12
  return remMonths > 0 ? `${years}y ${remMonths}mo` : `${years} year${years === 1 ? '' : 's'}`
}

export default function AdminArtistsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [search, setSearch] = useState('')
  const [roster, setRoster] = useState<ArtistRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('gigsPerformed')
  const [sortDesc, setSortDesc] = useState(true)
  const [tierFilter, setTierFilter] = useState('')
  const [actioningId, setActioningId] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({})
  const [expandedNote, setExpandedNote] = useState<string | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') guardSignIn(router)
  }, [status, router])

  const fetchRoster = useCallback(async (q: string) => {
    try {
      const params = new URLSearchParams()
      if (q) params.set('search', q)
      const res = await fetch(`/api/admin/artists?${params.toString()}`)
      if (!res.ok) {
        if (res.status === 403) throw new Error('You do not have access to this page')
        throw new Error('Could not load artist roster')
      }
      const json = await res.json()
      setRoster(json.roster)
      setError('')
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status !== 'authenticated') return
    setLoading(true)
    fetchRoster(search)
  }, [status, fetchRoster]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    fetchRoster(search)
  }

  const handleHeadlinerToggle = async (artist: ArtistRow) => {
    const granting = !artist.isSceneStatusHeadliner
    if (granting) {
      const ok = await confirm({ title: `Grant ${artist.name} Headliner status?`, body: 'This is meant to be earned deliberately, not automatic.', confirmLabel: 'Grant Headliner' })
      if (!ok) return
    } else {
      const ok = await confirm({ title: `Remove ${artist.name}'s Headliner status?`, confirmLabel: 'Remove', destructive: true })
      if (!ok) return
    }
    setActioningId(artist.id)
    try {
      const res = await fetch(`/api/admin/artists/${artist.id}/headliner`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ headliner: granting, note: granting ? (noteDraft[artist.id] || '') : undefined }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Update failed')
      showToast(granting ? `${artist.name} is now a Headliner.` : `Headliner status removed.`, 'success')
      await fetchRoster(search)
    } catch (err: any) {
      showToast(err.message || 'Update failed', 'error')
    } finally {
      setActioningId(null)
    }
  }

  const filtered = tierFilter ? roster.filter((a) => a.sceneStatus === tierFilter) : roster
  const sorted = [...filtered].sort((a, b) => {
    let cmp = 0
    if (sortKey === 'name') cmp = a.name.localeCompare(b.name)
    else if (sortKey === 'firstGigDate') cmp = (a.firstGigDate || '').localeCompare(b.firstGigDate || '')
    else {
      const av = (a[sortKey] as number | null) ?? -Infinity
      const bv = (b[sortKey] as number | null) ?? -Infinity
      cmp = av - bv
    }
    return sortDesc ? -cmp : cmp
  })

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDesc((d) => !d)
    else {
      setSortKey(key)
      setSortDesc(true)
    }
  }

  const sortButton = (key: SortKey, label: string) => (
    <Button
      variant="text-toggle"
      fullWidth={false}
      selected={sortKey === key}
      onClick={() => toggleSort(key)}
    >
      {label}{sortKey === key ? (sortDesc ? ' ↓' : ' ↑') : ''}
    </Button>
  )

  if (status === 'loading' || (loading && roster.length === 0)) return (<><SiteNav /><BrandLoader /></>)
  if (!session) return <SiteNav />

  return (
    <>
      <SiteNav />
      <DashboardShell>
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '1000px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6) 96px' }}>{/* token-ok(spacing-literal): 96px used under 10 times, no exact token (GEN-2609-107) */}
          {/* lg:hidden - now redundant on desktop once DashboardShell's sidebar is there; still the only way back on mobile */}
          <div className="lg:hidden">
            <BackLink href="/dashboard/admin" label="Back to Dashboard" />
          </div>

          <PageTitle style={{ marginTop: 'var(--afa-space-3)', marginBottom: 'var(--afa-space-2)' }}>
            Artist Roster
          </PageTitle>
          <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-5)', maxWidth: '680px' }}>
            Rising and Featured are fully automatic — thresholds live at{' '}
            <Link href="/dashboard/admin/settings" style={{ color: 'var(--afa-amber)', fontWeight: 700 }}>Platform Settings</Link>.
            Headliner is the one manual call here — deliberately not a formula. Organiser ratings are private everywhere except this page, where they're shown to inform your decision.
          </p>

          <form onSubmit={handleSearchSubmit} className="flex flex-col lg:flex-row" style={{ gap: 'var(--afa-space-10px)', marginBottom: 'var(--afa-space-3)' }}>
            <SearchInputBox
              value={search}
              onChange={setSearch}
              placeholder="Search artist name..."
              className="lg:flex-1"
            />
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              style={{ padding: 'var(--afa-space-10px) var(--afa-space-3)', borderRadius: 'var(--afa-radius-lg)', border: '1px solid var(--afa-border-resting)', fontSize: 'var(--afa-text-body)', background: 'var(--afa-surface-page)', color: 'var(--afa-text-primary)' }}
            >
              <option value="">All tiers</option>
              {Object.entries(TIER_STYLE).map(([key, s]) => (
                <option key={key} value={key}>{s.label}</option>
              ))}
            </select>
            <Button
              variant="outline-accent"
              size="md"
              fullWidth={false}
              type="submit"
            >
              Search
            </Button>
          </form>

          <div style={{ display: 'flex', gap: 'var(--afa-space-4)', marginBottom: 'var(--afa-space-4)', flexWrap: 'wrap', padding: '0 var(--afa-space-1)' }}>
            {sortButton('name', 'Name')}
            {sortButton('gigsPerformed', 'Gigs')}
            {sortButton('hypeScore', 'Hype Score')}
            {sortButton('firstGigDate', 'Time in Scene')}
            {sortButton('organiserAvgRating', 'Organiser Rating')}
            {sortButton('verifiedAttendees', 'Verified Attendees')}
            {sortButton('featuredOrganiserCount', 'Featured Progress')}
          </div>

          {error && <div style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-error-bright)', marginBottom: 'var(--afa-space-4)' }}>{error}</div>}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-10px)' }}>
            {sorted.length === 0 && !loading && (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-secondary)' }}>No artists match.</p>
            )}
            {sorted.map((a) => {
              const tier = TIER_STYLE[a.sceneStatus]
              return (
                <div
                  key={a.id}
                  data-afa-artist-card
                  style={{
                    background: 'var(--afa-surface-page)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-4)',
                    border: a.isSceneStatusHeadliner ? '1px solid var(--afa-amber)' : '1px solid var(--afa-tint-08)',
                  }}
                >
                  <div className="flex flex-col lg:flex-row lg:justify-between lg:items-start" style={{ gap: 'var(--afa-space-3)' }}>
                    <div style={{ display: 'flex', gap: 'var(--afa-space-3)', alignItems: 'center' }}>
                      <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: a.avatar ? `url(${a.avatar}) center/cover` : 'var(--afa-surface-inverse)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--afa-text-primary)', fontWeight: 700, flexShrink: 0 }}>
                        {!a.avatar && a.name.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <p style={{ fontSize: 'var(--afa-text-body-lg)', fontWeight: 700, color: 'var(--afa-text-primary)', display: 'flex', alignItems: 'center', gap: 'var(--afa-space-2)' }}>
                          {a.name}
                          <span style={{ fontSize: 'var(--afa-text-caption)', fontWeight: 700, padding: '3px 9px', borderRadius: 'var(--afa-radius-pill)', background: tier.bg, color: tier.color, textTransform: 'uppercase', letterSpacing: '0.03em' }}>{/* token-ok(spacing-literal): 3px/9px odd value, no exact token (GEN-2609-107) */}
                            {tier.label}
                          </span>
                        </p>
                        <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', marginTop: 'var(--afa-space-2px)' }}>
                          {timeInScene(a.firstGigDate)} in the scene
                        </p>
                      </div>
                    </div>

                    <div className="lg:items-end" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-6px)', flexShrink: 0 }}>
                      {a.isSceneStatusHeadliner ? (
                        <Button
                          variant="outline-neutral"
                          size="sm"
                          fullWidth={false}
                          onClick={() => handleHeadlinerToggle(a)}
                          disabled={actioningId === a.id}
                        >
                          Remove Headliner
                        </Button>
                      ) : (
                        <div style={{ display: 'flex', gap: 'var(--afa-space-6px)', alignItems: 'center' }}>
                          <input
                            value={noteDraft[a.id] || ''}
                            onChange={(e) => setNoteDraft({ ...noteDraft, [a.id]: e.target.value })}
                            placeholder="Reason (optional)..."
                            style={{ padding: '7px var(--afa-space-10px)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-border-resting)', fontSize: 'var(--afa-text-small)', width: '160px', background: 'var(--afa-surface-inverse)', color: 'var(--afa-text-primary)' }} // token-ok(spacing-literal): 7px odd value, no exact token (GEN-2609-107)
                          />
                          <Button variant="solid" size="md" fullWidth={false} onClick={() => handleHeadlinerToggle(a)} disabled={actioningId === a.id}>
                            ★ Grant Headliner
                          </Button>
                        </div>
                      )}
                      {a.headlinerNote && (
                        <Button
                          variant="text-link"
                          onClick={() => setExpandedNote(expandedNote === a.id ? null : a.id)}
                        >
                          {expandedNote === a.id ? 'Hide note' : 'View note'}
                        </Button>
                      )}
                    </div>
                  </div>

                  {expandedNote === a.id && a.headlinerNote && (
                    <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.7, marginTop: 'var(--afa-space-10px)', padding: 'var(--afa-space-2) var(--afa-space-10px)', background: 'var(--afa-amber-wash)', borderRadius: 'var(--afa-radius-sm)' }}>
                      &quot;{a.headlinerNote}&quot;
                    </p>
                  )}

                  {/* BUG-2609-076: a fixed grid (2 columns on a phone, 5 from lg), so
                      every card's stats sit on the same aligned row and no label wraps. */}
                  <div data-afa-artist-stats className="grid grid-cols-2 lg:grid-cols-5" style={{ columnGap: 'var(--afa-space-4)', rowGap: 'var(--afa-space-14px)', marginTop: 'var(--afa-space-14px)', paddingTop: 'var(--afa-space-14px)', borderTop: '1px solid var(--afa-tint-06)' }}>
                    <Stat label="Gigs Performed" value={a.gigsPerformed} />
                    <Stat
                      label="Hype Score"
                      value={a.hypeScore !== null ? <><Icon name="flame" size={16} style={INLINE_ICON_STYLE} /> {a.hypeScore}</> : '—'}
                      sub={a.hypeScore !== null ? `${a.hypeScoreShowsUsed} recent show${a.hypeScoreShowsUsed === 1 ? '' : 's'}` : 'Not enough scored shows'}
                    />
                    <Stat
                      label="Organiser Rating"
                      value={a.organiserAvgRating !== null ? `${a.organiserAvgRating.toFixed(1)} / 5` : '—'}
                      sub={a.organiserRatingCount > 0 ? `${a.organiserRatingCount} rating${a.organiserRatingCount === 1 ? '' : 's'}` : 'No ratings yet'}
                    />
                    <Stat
                      label="Verified Attendees"
                      value={a.verifiedAttendees}
                      sub={a.repeatAttendees > 0 ? `${a.repeatAttendees} repeat` : undefined}
                    />
                    <Stat
                      label="Featured Progress"
                      value={`${a.featuredOrganiserCount} / ${a.featuredVouchThreshold}`}
                      sub="distinct organisers"
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </main>
      </DashboardShell>
    </>
  )
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div data-afa-stat style={{ minWidth: 0 }}>
      <div style={{ fontFamily: 'var(--font-ui)', fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', lineHeight: 1 }}>{value}</div>
      <div data-afa-stat-label style={{ fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-primary)', opacity: 0.45, textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '3px', whiteSpace: 'nowrap' }}>{/* token-ok(spacing-literal): 3px odd value, no exact token (GEN-2609-107) */}
        {label}
      </div>
      {/* The detail sits on its own line so the label above never wraps. */}
      {sub && <div style={{ fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-primary)', opacity: 0.35 }}>{sub}</div>}
    </div>
  )
}
