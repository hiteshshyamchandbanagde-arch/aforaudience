'use client'

import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useCallback, useRef, ReactNode } from 'react'
import Link from 'next/link'
import SiteNav from '@/components/SiteNav'
import RangePicker from '@/components/RangePicker'
import BrandLoader from '@/components/BrandLoader'
import DashboardShell from '@/components/DashboardShell'
import { PageTitle, StatLabel } from '@/components/dashboard/PageTitle'
import { formatINR } from '@/lib/money-display'
import { useLocale } from '@/lib/i18n/translate'
import { timeAgo } from '@/lib/sales-time-ago'
import { axisDateLabel, showAxisLabel } from '@/lib/sales-axis'
import { revenueChartState } from '@/lib/sales-chart-state'
import { guardSignIn } from '@/lib/sign-in-guard'

interface EventRow {
  id: string
  title: string
  status: string
  totalSeats: number
  revenue: number
  collected: number
  dueAtEntry: number
  noShow: number
  ticketsSold: number
  bookings: number
}

interface TimelinePoint {
  date: string
  revenue: number
}

interface OverviewData {
  range: string
  totals: {
    grossRevenue: number
    collected: number
    dueAtEntry: number
    noShow: number
    expectedTotal: number
    hasAtEntry: boolean
    ticketsSold: number
    eventsCount: number
    confirmedBookingsCount: number
  }
  events: EventRow[]
  timeline: TimelinePoint[]
  generatedAt: string
}

const POLL_MS = 30000

const money = formatINR

export default function OrganiserSalesOverviewPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { t: tr, locale } = useLocale()
  const s = tr.organiserDashboard.sales
  const [range, setRange] = useState('all')
  const [data, setData] = useState<OverviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (status === 'unauthenticated') {
      guardSignIn(router)
    }
  }, [status, router])

  const fetchOverview = useCallback(async (r: string) => {
    try {
      const res = await fetch(`/api/organisers/sales-overview?range=${r}`)
      if (!res.ok) {
        if (res.status === 403) throw new Error(s.pageNoAccess)
        throw new Error(s.overviewLoadFailed)
      }
      const json = await res.json()
      setData(json)
      setRefreshedAt(new Date())
      setError('')
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [s])

  useEffect(() => {
    if (status !== 'authenticated') return
    setLoading(true)
    fetchOverview(range)
    if (pollRef.current) clearInterval(pollRef.current)
    pollRef.current = setInterval(() => fetchOverview(range), POLL_MS)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [status, range, fetchOverview])

  if (status === 'loading' || loading) return (<><SiteNav /><DashboardShell><BrandLoader label={tr.dashboardChrome.loading} /></DashboardShell></>)
  if (!session) return (<><SiteNav /><DashboardShell>{null}</DashboardShell></>)
  if (error && !data) return (<><SiteNav /><DashboardShell><div style={{ padding: 'var(--afa-space-32px)', color: 'var(--afa-error-bright)' }}>{error}</div></DashboardShell></>)
  if (!data) return (<><SiteNav /><DashboardShell><div style={{ padding: 'var(--afa-space-32px)' }}>{s.noData}</div></DashboardShell></>)

  const { totals, events, timeline } = data
  const maxTimelineRevenue = Math.max(1, ...timeline.map((t) => t.revenue))
  const chart = revenueChartState(timeline, totals.dueAtEntry)

  return (
    <>
      <SiteNav />
      <DashboardShell>
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '960px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 'var(--afa-space-5)', flexWrap: 'wrap', gap: 'var(--afa-space-3)' }}>
            <PageTitle>
              {s.title}
            </PageTitle>
            <span style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-muted)' }}>
              {refreshedAt ? s.updated.replace('{ago}', timeAgo(refreshedAt.toISOString(), s)).replace('{n}', String(POLL_MS / 1000)) : ''}
            </span>
          </div>

          <div style={{ marginBottom: 'var(--afa-space-6)' }}>
            <RangePicker value={range} onChange={setRange} />
          </div>

          {error && (
            <div style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-error-bright)', marginBottom: 'var(--afa-space-4)' }}>{s.staleData.replace('{error}', error)}</div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--afa-space-14px)', marginBottom: 'var(--afa-space-28px)' }}>
            {/* GEN-2612-006 - AFA never collects pay-at-entry money: split it. */}
            <SummaryCard
              id="sales-collected"
              label={s.collected}
              value={money(totals.collected)}
              sub={totals.hasAtEntry ? s.expectedTotal.replace('{amount}', money(totals.expectedTotal)) : undefined}
              note={totals.noShow > 0 ? s.noShowNotCollected.replace('{amount}', money(totals.noShow)) : undefined}
            />
            {totals.hasAtEntry && <SummaryCard id="sales-due-at-entry" label={s.dueAtEntry} value={money(totals.dueAtEntry)} />}
            <SummaryCard label={s.ticketsSold} value={String(totals.ticketsSold)} />
            <SummaryCard label={s.events} value={String(totals.eventsCount)} />
            <SummaryCard label={s.confirmedBookings} value={String(totals.confirmedBookingsCount)} />
          </div>

          <Section title={s.revenueOverTime}>
            {/* BUG-2612-052 - no lone unlabeled bar at ₹0 collected online. */}
            {chart.kind === 'no-sales' ? (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-muted)' }}>{s.noSalesInRange}</p>
            ) : chart.kind === 'no-online' ? (
              <p data-testid="sales-chart-empty" style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-muted)' }}>{s.noOnlineRevenueYet.replace('{due}', money(chart.dueAtEntry))}</p>
            ) : (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 'var(--afa-space-6px)', height: '140px', overflowX: 'auto', paddingBottom: 'var(--afa-space-1)' }}>
                {timeline.map((t, i) => (
                  <div key={t.date} data-testid="sales-axis-bar" title={`${axisDateLabel(t.date, locale)}: ${money(t.revenue)}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', minWidth: '44px' }}>
                    {/* BUG-2612-052 - the value on the bar, so a single bar still reads. */}
                    {t.revenue > 0 && (
                      <span data-testid="sales-axis-value" style={{ fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-1)', whiteSpace: 'nowrap' }}>{money(t.revenue)}</span>
                    )}
                    <div style={{ width: '18px', height: `${Math.max(4, (t.revenue / maxTimelineRevenue) * 90)}px`, background: 'var(--afa-fill-solid)', borderRadius: 'var(--afa-radius-xs) var(--afa-radius-xs) var(--afa-radius-sharp) var(--afa-radius-sharp)' }} />
                    <span data-testid="sales-axis-label" style={{ fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-muted)', marginTop: 'var(--afa-space-1)', whiteSpace: 'nowrap', visibility: showAxisLabel(i, timeline.length) ? 'visible' : 'hidden' }}>
                      {axisDateLabel(t.date, locale)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title={s.byEvent}>
            {events.length === 0 ? (
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-muted)' }}>{s.noEvents}</p>
            ) : (
              <>
              {/* BUG-2612-052 - under 480 px the 4-column table crushed its
                  headers together; there it is stacked cards instead. */}
              <style>{`
                .afa-sales-cards { display: none; }
                @media (max-width: 479px) {
                  .afa-sales-table { display: none !important; }
                  .afa-sales-cards { display: flex; }
                }
              `}</style>
              <div className="afa-sales-cards" style={{ flexDirection: 'column', gap: 'var(--afa-space-2)' }}>
                {events.map((e) => (
                  <Link
                    key={e.id}
                    data-testid="sales-by-event-card"
                    href={`/dashboard/organiser/events/${e.id}/sales?range=${range}`}
                    style={{ display: 'block', padding: 'var(--afa-space-3)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-tint-06)', textDecoration: 'none', color: 'var(--afa-text-primary)' }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 'var(--afa-text-body)', marginBottom: 'var(--afa-space-2)', overflowWrap: 'anywhere' }}>{e.title}</div>
                    <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--afa-space-2) var(--afa-space-3)', margin: 0 }}>
                      {[
                        { label: s.collected, value: money(e.collected) },
                        ...(e.dueAtEntry > 0 ? [{ label: s.dueAtEntry, value: money(e.dueAtEntry) }] : []),
                        { label: s.colTickets, value: `${e.ticketsSold} / ${e.totalSeats}` },
                        { label: s.colBookings, value: String(e.bookings) },
                      ].map((f) => (
                        <div key={f.label} style={{ minWidth: 0 }}>
                          <dt style={{ fontSize: 'var(--afa-text-micro)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.02em', color: 'var(--afa-text-muted)' }}>{f.label}</dt>
                          <dd style={{ margin: 0, fontSize: 'var(--afa-text-ui)' }}>{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                    {e.noShow > 0 && (
                      <div style={{ marginTop: 'var(--afa-space-2)', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-muted)' }}>{s.noShowNotCollected.replace('{amount}', money(e.noShow))}</div>
                    )}
                  </Link>
                ))}
              </div>
              <div className="afa-sales-table" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)' }}>
                <div data-testid="sales-by-event-head" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) repeat(3, minmax(0, 1fr))', columnGap: 'var(--afa-space-2)', fontSize: 'var(--afa-text-micro)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.02em', color: 'var(--afa-text-muted)', padding: '0 var(--afa-space-3)' }}>
                  <span>{s.colEvent}</span>
                  <span data-testid="sales-by-event-col-amount">{s.collected}</span>
                  <span>{s.colTickets}</span>
                  <span>{s.colBookings}</span>
                </div>
                {events.map((e) => (
                  <Link
                    key={e.id}
                    data-testid="sales-by-event-row"
                    href={`/dashboard/organiser/events/${e.id}/sales?range=${range}`}
                    style={{
                      display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) repeat(3, minmax(0, 1fr))', columnGap: 'var(--afa-space-2)', alignItems: 'center',
                      fontSize: 'var(--afa-text-ui)', padding: 'var(--afa-space-3)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-md)',
                      border: '1px solid var(--afa-tint-06)', textDecoration: 'none', color: 'var(--afa-text-primary)',
                    }}
                  >
                    <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{e.title}</span>
                    {/* GEN-2612-006b - Collected, same rule as the card; due / no-show as a muted sub-line. */}
                    <span data-testid="sales-by-event-collected" style={{ minWidth: 0 }}>
                      {money(e.collected)}
                      {e.dueAtEntry > 0 && (
                        <span data-testid="sales-by-event-due" style={{ display: 'block', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-muted)', overflowWrap: 'anywhere' }}>
                          {s.dueAtEntry} {money(e.dueAtEntry)}
                        </span>
                      )}
                      {e.noShow > 0 && (
                        <span data-testid="sales-by-event-noshow" style={{ display: 'block', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-muted)', overflowWrap: 'anywhere' }}>
                          {s.noShowNotCollected.replace('{amount}', money(e.noShow))}
                        </span>
                      )}
                    </span>
                    <span>{e.ticketsSold} / {e.totalSeats}</span>
                    <span>{e.bookings}</span>
                  </Link>
                ))}
              </div>
              </>
            )}
          </Section>
        </div>
      </main>
      </DashboardShell>
    </>
  )
}

function SummaryCard({ id, label, value, sub, note }: { id?: string; label: string; value: string; sub?: string; note?: string }) {
  return (
    <div data-testid={id} style={{ background: 'var(--afa-surface-raised)', border: '1px solid var(--afa-tint-08)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-4)' }}>
      <StatLabel style={{ marginBottom: 'var(--afa-space-6px)' }}>{label}</StatLabel>
      <p style={{ fontSize: 'var(--afa-text-subheading)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>{value}</p>
      {sub && <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', marginTop: 'var(--afa-space-1)' }}>{sub}</p>}
      {note && <p data-testid="sales-no-show" style={{ fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-muted)', marginTop: 'var(--afa-space-1)' }}>{note}</p>}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-06)' }}>
      <h2 style={{ fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-14px)' }}>{title}</h2>
      {children}
    </div>
  )
}
