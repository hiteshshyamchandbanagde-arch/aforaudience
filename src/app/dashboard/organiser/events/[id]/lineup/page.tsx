'use client'

import OverlapTimeline from '@/components/OverlapTimeline'
import type { TimelineView } from '@/lib/artist-overlap'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, use, useCallback } from 'react'
import SiteNav from '@/components/SiteNav'
import BackLink from '@/components/BackLink'
import { useToast } from '@/components/Toast'
import Badge from '@/components/ui/Badge'
import Button from '@/components/ui/Button'
import {
  DndContext,
  closestCenter,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import BrandLoader from '@/components/BrandLoader'
import MessageButton from '@/components/MessageButton'
import { STATUS_TONE } from '@/lib/statusStyle'
import { PageTitle } from '@/components/dashboard/PageTitle'
import PerformanceDirectPay from '@/components/dashboard/PerformanceDirectPay'
import { formatINR } from '@/lib/money-display'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { countText } from '@/lib/i18n/plural'
import { guardSignIn } from '@/lib/sign-in-guard'
import { formatClock } from '@/lib/format-date'

interface LineupSlot {
  id: string
  slot: number
  duration: number
  artistId: string
  artistName: string
  compensationType: 'PAID' | 'FREE' | 'BUY_IN'
  feeAmount: number | null
  buyInAmount: number | null
  startLabel: string | null
  endLabel: string | null
  isFeaturedVouch: boolean
}

interface EventInfo {
  id: string
  title: string
  startTime: string
  endTime: string
  maxPerformers: number | null
}

// GEN-2610-007 - the badge's label in the UI language; the stored type stays English.
const COMP_LABEL: Record<string, { label: (t: Dictionary['organiserDashboard']) => string; bg: string; color: string }> = {
  PAID: { label: (t) => t.eventDetail.compPaid, ...STATUS_TONE.sage },
  FREE: { label: (t) => t.yourEvents.free, bg: 'var(--afa-tint-06)', color: 'var(--afa-text-primary)' },
  BUY_IN: { label: (t) => t.eventDetail.compBuyIn, ...STATUS_TONE.gold },
}

function SortableRow({
  item,
  onDurationChange,
  onFeaturedToggle,
  overlap,
}: {
  item: LineupSlot
  onDurationChange: (id: string, duration: number) => void
  onFeaturedToggle: (id: string) => void
  /** Batch 4 B - approved overlap: both times stay on the row for the running order. */
  overlap?: TimelineView[]
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  const { t: tr } = useLocale()
  const l = tr.organiserDashboard.lineup
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }
  const comp = COMP_LABEL[item.compensationType] || COMP_LABEL.FREE
  const compAmount = item.compensationType === 'PAID' ? item.feeAmount : item.compensationType === 'BUY_IN' ? item.buyInAmount : null

  return (
    // BUG-2612-007 - two groups: identity (handle, slot, name + time) and
    // controls (Vouch, compensation, duration, Message). Side by side from
    // 768px (unchanged desktop row); below that the controls drop to a
    // second, wrapping line so the name keeps its width and the page never
    // scrolls sideways (see .afa-lineup-row rules in the page's <style>).
    <div
      ref={setNodeRef}
      className="afa-lineup-row"
      data-afa-lineup-row={item.id}
      style={{
        ...style,
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--afa-space-3)',
        padding: 'var(--afa-space-14px)',
        background: 'var(--afa-surface-raised)',
        borderRadius: 'var(--afa-radius-lg)',
        border: '1px solid var(--afa-tint-08)',
      }}
    >
      <div className="afa-lineup-main">
      <Button
        variant="icon"
        {...attributes}
        {...listeners}
        aria-label={l.dragToReorder}
        style={{
          cursor: 'grab',
          fontSize: 'var(--afa-text-lead)',
          color: 'var(--afa-text-muted)',
          padding: 'var(--afa-space-1) var(--afa-space-2)',
          touchAction: 'none',
        }}
      >
        ⠿
      </Button>

      <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'var(--afa-fill-solid)', color: 'var(--afa-on-fill-solid)', fontSize: 'var(--afa-text-ui)', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {item.slot}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <p data-afa-lineup-artist style={{ fontWeight: 600, fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {item.artistName}
        </p>
        {item.startLabel && item.endLabel && (
          <p data-afa-lineup-time style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-muted)', whiteSpace: 'nowrap' }}>{item.startLabel} – {item.endLabel}</p>
        )}
        {overlap?.map((t, i) => (
          <div key={i} data-afa-lineup-overlap style={{ marginTop: 'var(--afa-space-1)', padding: 'var(--afa-space-2)', background: 'var(--afa-amber-wash)', border: '1px solid var(--afa-amber-border)', borderRadius: 'var(--afa-radius-sm)' }}>
            <OverlapTimeline timeline={t} a={tr.artistDashboard} />
          </div>
        ))}
      </div>
      </div>

      <div className="afa-lineup-controls">

      <Button
        // bare-reason: compact star toggle sized to the lineup row (micro type, 5px padding) with a star glyph that changes with the state; toggle-pill is the larger filter pill. Its on-state reads --afa-selected* (GEN-2609-119 G3)
        variant="bare"
        onClick={() => onFeaturedToggle(item.id)}
        title={
          item.isFeaturedVouch
            ? l.removeVouchTip
            : l.vouchTip
        }
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--afa-space-1)',
          padding: '5px var(--afa-space-10px)', // token-ok(spacing-literal): 5px odd value, no exact token (GEN-2609-107)
          borderRadius: 'var(--afa-radius-pill)',
          fontSize: 'var(--afa-text-micro)',
          fontWeight: 700,
          whiteSpace: 'nowrap',
          border: item.isFeaturedVouch ? '1px solid var(--afa-selected-border)' : '1px solid var(--afa-border-resting)',
          background: item.isFeaturedVouch ? 'var(--afa-selected-bg)' : 'transparent',
          color: item.isFeaturedVouch ? 'var(--afa-selected)' : 'var(--afa-text-muted)',
        }}
      >
        {item.isFeaturedVouch ? l.featured : l.vouchFeatured}
      </Button>

      <Badge variant="status-compact" tone={comp}>{comp.label(tr.organiserDashboard)}{compAmount ? ` · ${formatINR(compAmount)}` : ''}</Badge>

      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-1)' }}>
        <input
          type="number"
          min={1}
          max={180}
          value={item.duration}
          onChange={(e) => onDurationChange(item.id, Number(e.target.value))}
          style={{ width: '56px', padding: 'var(--afa-space-6px) var(--afa-space-2)', borderRadius: 'var(--afa-radius-sm)', border: '1px solid var(--afa-border-resting)', fontSize: 'var(--afa-text-ui)', textAlign: 'center', background: 'var(--afa-surface-raised)', color: 'var(--afa-text-primary)' }}
        />
        <span style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-muted)' }}>{l.min}</span>
      </div>

      <MessageButton contextType="PERFORMANCE" contextId={item.id} label={l.message} />
      </div>
    </div>
  )
}

export default function LineupBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { data: session, status } = useSession()
  const router = useRouter()
  const [event, setEvent] = useState<EventInfo | null>(null)
  const [lineup, setLineup] = useState<LineupSlot[]>([])
  const [overlapByArtist, setOverlapByArtist] = useState<Record<string, TimelineView[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const { showToast } = useToast()
  const { locale, t: tr } = useLocale()
  const l = tr.organiserDashboard.lineup

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } })
  )

  useEffect(() => {
    if (status === 'unauthenticated') {
      guardSignIn(router)
    }
  }, [status, router])

  const fetchLineup = useCallback(async () => {
    try {
      const res = await fetch(`/api/events/${id}/lineup`)
      if (!res.ok) {
        if (res.status === 403) throw new Error(l.noAccess)
        throw new Error(l.loadFailed)
      }
      const json = await res.json()
      setEvent(json.event)
      setLineup(json.lineup)
      setError('')
      // Batch 4 B - approved overlaps on this show, both sides, by artist.
      const ov = await fetch(`/api/events/${id}/overlaps`).catch(() => null)
      if (ov?.ok) {
        const data = (await ov.json()) as { asNew: Array<{ artistId: string; status: string; timeline: TimelineView }>; asBooked: Array<{ artistId: string; status: string; timeline: TimelineView }> }
        const byArtist: Record<string, TimelineView[]> = {}
        for (const o of [...data.asNew, ...data.asBooked]) if (o.status === 'APPROVED') (byArtist[o.artistId] ||= []).push(o.timeline)
        setOverlapByArtist(byArtist)
      }
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [id, l])

  useEffect(() => {
    if (status !== 'authenticated') return
    fetchLineup()
  }, [status, fetchLineup])

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    if (!over || active.id === over.id) return
    setLineup((items) => {
      const oldIndex = items.findIndex((i) => i.id === active.id)
      const newIndex = items.findIndex((i) => i.id === over.id)
      const reordered = arrayMove(items, oldIndex, newIndex).map((item, idx) => ({ ...item, slot: idx + 1 }))
      return reordered
    })
    setDirty(true)
  }

  const handleDurationChange = (itemId: string, duration: number) => {
    setLineup((items) => {
      const updated = items.map((i) => (i.id === itemId ? { ...i, duration: Math.max(1, Math.min(180, duration || 1)) } : i))
      return recomputeLabels(updated, event?.startTime)
    })
    setDirty(true)
  }

  const handleFeaturedToggle = (itemId: string) => {
    setLineup((items) => items.map((i) => (i.id === itemId ? { ...i, isFeaturedVouch: !i.isFeaturedVouch } : i)))
    setDirty(true)
  }

  const [broadcastDraft, setBroadcastDraft] = useState('')
  const [broadcasting, setBroadcasting] = useState(false)

  const handleBroadcast = async () => {
    const text = broadcastDraft.trim()
    if (!text) return
    setBroadcasting(true)
    try {
      const res = await fetch('/api/messages/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId: id, body: text }),
      })
      const data = await res.json()
      if (res.ok) {
        showToast(countText(locale, data.sentTo, l.sentToOne, l.sentToOther), 'success')
        setBroadcastDraft('')
      } else {
        showToast(data.error || l.broadcastFailed, 'error')
      }
    } catch {
      showToast(l.broadcastFailed, 'error')
    } finally {
      setBroadcasting(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/events/${id}/lineup`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: lineup.map((i) => ({ performanceId: i.id, duration: i.duration, isFeaturedVouch: i.isFeaturedVouch })) }),
      })
      if (!res.ok) throw new Error(l.saveLineupFailed)
      const json = await res.json()
      setLineup(json.lineup)
      setDirty(false)
      showToast(l.saved, 'success')
    } catch (err: any) {
      showToast(err.message || l.saveFailed, 'error')
    } finally {
      setSaving(false)
    }
  }

  if (status === 'loading' || loading) return (<><SiteNav /><BrandLoader label={tr.dashboardChrome.loading} /></>)
  if (!session) return <SiteNav />
  if (error && !event) return (<><SiteNav /><div style={{ padding: 'var(--afa-space-32px)', color: 'var(--afa-error-bright)' }}>{error}</div></>)
  if (!event) return (<><SiteNav /><div style={{ padding: 'var(--afa-space-32px)' }}>{l.noData}</div></>)

  return (
    <>
      <SiteNav />
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
        {/* BUG-2612-007 - SortableRow layout. From 768px: one row, the
            identity group takes the free width (unchanged desktop look).
            Below 768px the controls wrap onto their own line so the artist
            name keeps its width and nothing overflows sideways at 390px. */}
        <style>{`
          .afa-lineup-main { display: flex; align-items: center; gap: var(--afa-space-3); flex: 1 1 0; min-width: 0; }
          .afa-lineup-controls { display: flex; align-items: center; gap: var(--afa-space-3); flex: 0 0 auto; }
          @media (max-width: 767px) {
            .afa-lineup-row { flex-wrap: wrap; }
            .afa-lineup-main { flex-basis: 100%; }
            .afa-lineup-controls { flex: 1 1 100%; flex-wrap: wrap; gap: var(--afa-space-2); min-width: 0; }
          }
        `}</style>
        <div style={{ maxWidth: '760px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6) 96px' }}>{/* token-ok(spacing-literal): 96px used under 10 times, no exact token (GEN-2609-107) */}
          <BackLink href={`/dashboard/organiser/events/${id}`} label={l.backToEvent} />

          <PageTitle style={{ marginTop: 'var(--afa-space-3)', marginBottom: 'var(--afa-space-6px)' }}>
            {l.title.replace('{title}', event.title)}
          </PageTitle>
          <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-6)' }}>
            {l.intro.replace('{time}', formatClock(event.startTime))}
            {event.maxPerformers !== null && countText(locale, event.maxPerformers, l.maxPerformersOne, l.maxPerformersOther)}
          </p>

          {error && (
            <div style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-error-bright)', marginBottom: 'var(--afa-space-4)' }}>{error}</div>
          )}

          {/* D3 - artist fees I owe / buy-ins owed to me, paid directly (renders nothing when none) */}
          <PerformanceDirectPay side="ORGANISER" eventId={id} />

          {lineup.length > 0 && (
            <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-4)', marginBottom: 'var(--afa-space-4)', border: '1px solid var(--afa-tint-08)' }}>
              <p style={{ fontSize: 'var(--afa-text-small)', fontWeight: 600, color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-2)' }}>
                {l.broadcastHint}
              </p>
              <div style={{ display: 'flex', gap: 'var(--afa-space-2)' }}>
                <input
                  value={broadcastDraft}
                  onChange={(e) => setBroadcastDraft(e.target.value.slice(0, 2000))}
                  placeholder={l.broadcastPlaceholder}
                  style={{ flex: 1, minWidth: 0, padding: 'var(--afa-space-10px) var(--afa-space-3)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-border-resting)', fontSize: 'var(--afa-text-ui)', background: 'var(--afa-surface-raised)', color: 'var(--afa-text-primary)' }}
                />
                <Button
                  variant="primary"
                  size="md"
                  fullWidth={false}
                  onClick={handleBroadcast}
                  disabled={broadcasting || !broadcastDraft.trim()}
                  style={{ opacity: broadcasting || !broadcastDraft.trim() ? 0.6 : 1 }}
                >
                  {l.sendToAll}
                </Button>
              </div>
            </div>
          )}

          {lineup.length === 0 ? (
            <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-32px)', textAlign: 'center', border: '1px solid var(--afa-tint-06)' }}>
              <p style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-secondary)' }}>
                {l.empty}
              </p>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={lineup.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)' }}>
                  {lineup.map((item) => (
                    <SortableRow key={item.id} item={item} onDurationChange={handleDurationChange} onFeaturedToggle={handleFeaturedToggle} overlap={overlapByArtist[item.artistId]} />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}

          {lineup.length > 0 && (
            <div data-afa-action-row style={{ position: 'sticky', bottom: 'calc(24px + var(--afa-tab-bar-clearance, 0px))', marginTop: 'var(--afa-space-6)', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 'var(--afa-space-3)' }}>
              <Button
                variant="primary"
                size="lg"
                fullWidth={false}
                onClick={handleSave}
                disabled={!dirty || saving}
                style={{
                  background: dirty ? undefined : 'var(--afa-tint-30)',
                  cursor: dirty && !saving ? 'pointer' : 'not-allowed',
                  opacity: 1,
                }}
              >
                {saving ? l.saving : l.saveLineup}
              </Button>
            </div>
          )}
        </div>
      </main>
    </>
  )
}

// Client-side recompute so duration edits reflect in the visible time
// blocks immediately, without waiting on a round trip. The server
// recomputes the same way on save/fetch — this is just for responsive
// UI, not the source of truth.
function recomputeLabels(items: LineupSlot[], startTime?: string): LineupSlot[] {
  if (!startTime) return items
  const base = parseTimeToMinutes(startTime)
  if (base === null) return items
  let cursor = base
  return items.map((item) => {
    const start = cursor
    const end = cursor + item.duration
    cursor = end
    return { ...item, startLabel: minutesToLabel(start), endLabel: minutesToLabel(end) }
  })
}

function parseTimeToMinutes(value: string): number | null {
  if (!value) return null
  let m = value.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (m) {
    const h = parseInt(m[1], 10)
    const min = parseInt(m[2], 10)
    if (h >= 0 && h < 24 && min >= 0 && min < 60) return h * 60 + min
  }
  m = value.trim().match(/^(\d{1,2}):(\d{2})\s*([APap][Mm])$/)
  if (m) {
    let h = parseInt(m[1], 10) % 12
    const min = parseInt(m[2], 10)
    if (/pm/i.test(m[3])) h += 12
    return h * 60 + min
  }
  return null
}

function minutesToLabel(totalMinutes: number): string {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440
  const h24 = Math.floor(wrapped / 60)
  const min = wrapped % 60
  const period = h24 < 12 ? 'AM' : 'PM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${h12}:${String(min).padStart(2, '0')} ${period}`
}
