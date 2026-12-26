'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, use } from 'react'
import Link from 'next/link'
import SiteNav from '@/components/SiteNav'
import BackLink from '@/components/BackLink'
import { useToast } from '@/components/Toast'
import { currentPathForVerify, errorWithVerifyAction } from '@/lib/phone-gate'
import BrandLoader from '@/components/BrandLoader'
import { ErrorBanner, PageHead, Card, SectionTitle, StatusPill, Button } from '@/components/dashboard/VenuePortalUI'
import { Icon, INLINE_ICON_STYLE } from '@/components/Icon'
import { formatINR } from '@/lib/money-display'
import { useLocale } from '@/lib/i18n/translate'
import { countText } from '@/lib/i18n/plural'
import { formatVenueAddress } from '@/lib/venue-address'
import { guardSignIn } from '@/lib/sign-in-guard'

interface SeatSection {
  id: string
  name: string
  seats: number
  price: number
}

interface Venue {
  id: string
  name: string
  address: string
  city: string
  state?: string | null
  country?: string | null
  capacity: number
  acousticRating?: number
  facilities: string[]
  seatMap?: { sections?: SeatSection[] } | null
  seatingMode?: 'GENERAL_ADMISSION' | 'NUMBERED'
  seats?: { tierLabel: string; level: string }[]
  zonePrices?: { level: string; zoneName: string; suggestedPrice: number | null }[]
  rateType?: 'HOURLY' | 'DAILY' | 'FLEXIBLE' | null
  hourlyRate?: number | null
  dailyRate?: number | null
  isApproved: boolean
  createdAt: string
}

export default function VenueDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { data: session, status } = useSession()
  const router = useRouter()
  const [venue, setVenue] = useState<Venue | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toggling, setToggling] = useState(false)
  const { showToast } = useToast()
  const { locale, t: tr } = useLocale()
  const v = tr.venueDashboard.venueView
  const statusText = tr.venueDashboard.myVenues
  const seatsText = (n: number) => countText(locale, n, v.seatsOne, v.seatsOther)

  useEffect(() => {
    if (status === 'unauthenticated') {
      guardSignIn(router)
    }
  }, [status, router])

  const fetchVenue = async () => {
    try {
      const res = await fetch(`/api/venues/${id}/owner`)
      if (!res.ok) {
        if (res.status === 403) throw new Error(v.accessDenied)
        throw new Error(v.notFound)
      }
      const data = await res.json()
      setVenue(data)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (session?.user) {
      fetchVenue()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, id])

  const togglePublish = async () => {
    if (!venue) return
    setToggling(true)
    try {
      const res = await fetch(`/api/venues/${venue.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publish: !venue.isApproved }),
      })
      const data = await res.json()
      // The server already gives a specific, actionable message (e.g. the
      // publish-gate reason for NUMBERED venues) - a hardcoded generic
      // string here was throwing that away. Surfacing via toast instead of
      // the page-level `error` state, since that state blanks the entire
      // page (looked like a navigation/redirect, not an inline error).
      // BUG-2612-018 - a phone-gate 403 gets a "Verify now" action.
      if (!res.ok) throw errorWithVerifyAction(data.error || v.publishFailed, data, tr.addPhone.verifyNowAction, currentPathForVerify())
      setVenue(data)
      showToast(data.isApproved ? v.published : v.unpublished, 'success')
    } catch (err: any) {
      showToast(err.message || v.publishFailed, 'error', err.toastAction)
    } finally {
      setToggling(false)
    }
  }

  if (status === 'loading' || loading) return (<><SiteNav /><BrandLoader label={tr.dashboardChrome.loading} /></>)
  if (!session) return <SiteNav />
  if (error) return (<><SiteNav /><div style={{ padding: 'var(--afa-space-32px)', color: 'var(--afa-error-bright)' }}>{error}</div></>)
  if (!venue) return (<><SiteNav /><div style={{ padding: 'var(--afa-space-32px)' }}>{v.notFound}</div></>)

  const sections = venue.seatMap?.sections || []

  // NUMBERED venues have no seatMap.sections - their zones live in real
  // Seat/VenueZonePrice rows instead (same data event-creation pricing
  // reads). Grouping by level+zoneName (not zoneName alone) so same-named
  // zones on different levels stay distinct rows with their own price -
  // found live (28 Jul) that this was previously merging them into one
  // row and always showing the level='' (Main) price for every level.
  const numberedZones = (() => {
    if (venue.seatingMode !== 'NUMBERED' || !venue.seats) return []
    const counts = new Map<string, { level: string; zoneName: string; count: number }>()
    for (const seat of venue.seats) {
      const key = `${seat.level}::${seat.tierLabel}`
      const existing = counts.get(key)
      if (existing) existing.count += 1
      else counts.set(key, { level: seat.level, zoneName: seat.tierLabel, count: 1 })
    }
    const priceByZone = new Map<string, number | null>()
    for (const zp of venue.zonePrices || []) {
      priceByZone.set(`${zp.level}::${zp.zoneName}`, zp.suggestedPrice)
    }
    return Array.from(counts.values())
      .sort((a, b) => a.level.localeCompare(b.level) || a.zoneName.localeCompare(b.zoneName))
      .map((z) => ({
        ...z,
        price: priceByZone.get(`${z.level}::${z.zoneName}`) ?? null,
      }))
  })()
  // Price Range stat box: same gap as the zone-list fix above missed -
  // numberedZones already resolves real per-zone prices for NUMBERED
  // venues, but this summary number was still reading GA-only `sections`
  // only, showing "—" even when zones were fully priced.
  const prices =
    venue.seatingMode === 'NUMBERED'
      ? numberedZones.map((z) => Number(z.price) || 0).filter((p) => p > 0)
      : sections.map((s) => Number(s.price) || 0).filter((p) => p > 0)
  const minPrice = prices.length ? Math.min(...prices) : null
  const maxPrice = prices.length ? Math.max(...prices) : null

  return (
    <>
      <SiteNav />
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-page)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '760px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6) var(--afa-space-80px)' }}>
          <BackLink href="/dashboard/venue" label={v.backToVenues} />

          <div style={{ marginTop: 'var(--afa-space-5)' }}>
            <PageHead
              eyebrow={v.eyebrow}
              title={venue.name}
              description={formatVenueAddress(venue)}
            >
              <StatusPill tone={venue.isApproved ? 'sage' : 'gold'}>
                {venue.isApproved ? statusText.statusPublished : statusText.statusDraft}
              </StatusPill>
            </PageHead>
          </div>

          {error && (
            <ErrorBanner style={{ marginBottom: 'var(--afa-space-5)' }}>{error}</ErrorBanner>
          )}

          <Card style={{ padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)' }}>
            <SectionTitle n="01" title={v.overview} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--afa-space-5)', marginBottom: 'var(--afa-space-6)' }}>
              <div>
                <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{v.totalCapacity}</p>
                <p style={{ fontSize: 'var(--afa-text-heading)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>{seatsText(venue.capacity)}</p>
              </div>
              <div>
                <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{v.priceRange}</p>
                <p style={{ fontSize: 'var(--afa-text-heading)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>
                  {minPrice !== null ? (minPrice === maxPrice ? formatINR(minPrice) : `${formatINR(minPrice)}–${formatINR(maxPrice!)}`) : '—'}
                </p>
              </div>
              {/* QA walkthrough 30 Nov 2026 - the price above is the audience's
                  ticket price; show what organisers pay to hire the space too. */}
              <div data-afa-venue-rental-rate>
                <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{tr.venueDashboard.venueEdit.rentalRate}</p>
                <p style={{ fontSize: 'var(--afa-text-heading)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>
                  {venue.rateType === 'HOURLY' && venue.hourlyRate
                    ? statusText.hourlyRate.replace('{amount}', formatINR(venue.hourlyRate))
                    : venue.rateType === 'DAILY' && venue.dailyRate
                    ? statusText.dailyRate.replace('{amount}', formatINR(venue.dailyRate))
                    : statusText.flexibleRate}
                </p>
              </div>
              <div>
                <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginBottom: 'var(--afa-space-1)' }}>{v.acousticRating}</p>
                <p style={{ fontSize: 'var(--afa-text-heading)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>{v.notRatedYet}</p>
              </div>
            </div>

            {venue.facilities && venue.facilities.length > 0 && (
              <div style={{ marginBottom: 'var(--afa-space-6)' }}>
                <h2 style={{ fontSize: 'var(--afa-text-body)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-10px)' }}>{v.facilities}</h2>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
                  {venue.facilities.map((facility) => (
                    <span key={facility} style={{ fontSize: 'var(--afa-text-ui)', padding: '5px var(--afa-space-3)', background: 'var(--afa-surface-page)', borderRadius: 'var(--afa-radius-pill)', color: 'var(--afa-text-primary)' }}>{/* token-ok(spacing-literal): 5px odd value, no exact token (GEN-2609-107) */}
                      {facility}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card style={{ padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)' }}>
            <SectionTitle n="02" title={v.seatingSections} />
            <div>
              {venue.seatingMode === 'NUMBERED' ? (
                numberedZones.length === 0 ? (
                  <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
                    {v.noSeatMap}
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)' }}>
                    {numberedZones.map((z) => (
                      <div
                        key={`${z.level}::${z.zoneName}`}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: 'var(--afa-space-3) var(--afa-space-4)',
                          background: 'var(--afa-surface-page)',
                          borderRadius: 'var(--afa-radius-md)',
                          fontSize: 'var(--afa-text-body)',
                        }}
                      >
                        <span style={{ fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                          {z.zoneName}{z.level ? ` · ${z.level}` : ''}
                        </span>
                        <span style={{ color: 'var(--afa-text-primary)', opacity: 0.7 }}>{seatsText(z.count)}</span>
                        <span style={{ fontWeight: 700, color: 'var(--afa-fill-solid)' }}>
                          {z.price === null ? (
                            '—'
                          ) : z.price > 0 ? (
                            formatINR(z.price)
                          ) : (
                            // Rule (Hitesh, 27 Jul): ₹0 is a valid,
                            // explicit "Free" zone now - must read as
                            // intentional, not as "—" (which means
                            // "never priced" here) or a broken price.
                            <span
                              style={{
                                fontSize: 'var(--afa-text-micro)',
                                fontWeight: 700,
                                color: 'var(--afa-amber)',
                                background: 'var(--afa-amber-tint)',
                                padding: '3px var(--afa-space-2)', // token-ok(spacing-literal): 3px odd value, no exact token (GEN-2609-107)
                                borderRadius: 'var(--afa-radius-xs)',
                                letterSpacing: '0.02em',
                              }}
                            >
                              {v.free}
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              ) : sections.length === 0 ? (
                <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>{v.noSections}</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)' }}>
                  {sections.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: 'var(--afa-space-3) var(--afa-space-4)',
                        background: 'var(--afa-surface-page)',
                        borderRadius: 'var(--afa-radius-md)',
                        fontSize: 'var(--afa-text-body)',
                      }}
                    >
                      <span style={{ fontWeight: 600, color: 'var(--afa-text-primary)' }}>{s.name}</span>
                      <span style={{ color: 'var(--afa-text-primary)', opacity: 0.7 }}>{seatsText(s.seats)}</span>
                      <span style={{ fontWeight: 700, color: 'var(--afa-fill-solid)' }}>
                        {Number(s.price) > 0 ? (
                          formatINR(s.price)
                        ) : (
                          // Rule (Hitesh, 27 Jul): a ₹0 price must read as
                          // an intentional "Free" section to anyone
                          // viewing the venue, not as a blank/broken
                          // price field - same fix as the owner-side
                          // SeatSectionEditor.
                          <span
                            style={{
                              fontSize: 'var(--afa-text-micro)',
                              fontWeight: 700,
                              color: 'var(--afa-amber)',
                              background: 'var(--afa-amber-tint)',
                              padding: '3px var(--afa-space-2)', // token-ok(spacing-literal): 3px odd value, no exact token (GEN-2609-107)
                              borderRadius: 'var(--afa-radius-xs)',
                              letterSpacing: '0.02em',
                            }}
                          >
                            {v.free}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <div data-afa-action-row style={{ display: 'flex', gap: 'var(--afa-space-3)', flexWrap: 'wrap' }}>
            <Link
              href={`/dashboard/venue/${venue.id}/edit`}
              style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-on-fill-solid)', background: 'var(--afa-fill-solid)', textDecoration: 'none', padding: 'var(--afa-space-3) var(--afa-space-6)', borderRadius: 'var(--afa-radius-md)' }}
            >
              {v.editVenue}
            </Link>
            <Link
              href={`/dashboard/venue/${venue.id}/sales`}
              style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)', background: 'transparent', border: '1px solid var(--afa-tint-20)', textDecoration: 'none', padding: 'var(--afa-space-3) var(--afa-space-6)', borderRadius: 'var(--afa-radius-md)' }}
            >
              <Icon name="trendUp" size={16} style={INLINE_ICON_STYLE} /> {v.revenue}
            </Link>
            <Button
              onClick={togglePublish}
              disabled={toggling}
              variant={venue.isApproved ? 'outline' : 'primary'}
              style={{ opacity: toggling ? 0.6 : 1 }}
            >
              {toggling ? v.updating : venue.isApproved ? v.unpublish : v.publishVenue}
            </Button>
          </div>
        </div>
      </main>
    </>
  )
}
