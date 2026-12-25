'use client'

import { TICKET_SECTION_ORDER, ticketSection, type TicketSection } from '@/lib/ticket-sections'
import { refundNote } from '@/lib/refund-owed'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import SiteNav from '@/components/SiteNav'
import BrandLoader from '@/components/BrandLoader'
import DashboardShell from '@/components/DashboardShell'
import MessageButton from '@/components/MessageButton'
import { ErrorBanner } from '@/components/ErrorBanner'
import { EventPoster } from '@/components/EventCard'
import { CalendarIcon, PinIcon, ClockIcon, CheckIcon, BanIcon, RefundIcon, DownloadIcon, MessageIcon, TicketIcon } from '@/components/icons/EventIcons'
import { useLocale, type Dictionary } from '@/lib/i18n/translate'
import { STATUS_TONE, FILL_SOLID_BORDER_TINT } from '@/lib/statusStyle'
import Badge from '@/components/ui/Badge'
import Button from '@/components/ui/Button'
import StubRow from '@/components/ui/StubRow'
import { formatDate } from '@/lib/format-date'
import { useConfirm } from '@/components/ConfirmDialog'
import { localisedConfirm } from '@/lib/confirm-action-copy'
import { REFUND_CHANGED_REASON } from '@/lib/refund-rule'
import { cancelSheetCopy, cancelSheetLines, computeRefund, isCheckedIn, eventStartInstant as refundStartInstant, type RefundPreview } from '@/lib/refund-policy'
import { splitUnfinishedCheckouts } from '@/lib/unfinished-checkout'
import { readOfflineTickets, saveOfflineTickets, type OfflineTicket, type OfflineTicketsSnapshot } from '@/lib/offline-tickets'
import { lastSignedInUserId, requestOfflineShell } from '@/lib/sw-cache'
import CompanionTagger from '@/components/CompanionTagger'
import { showTagFriends } from '@/lib/companion-slots'
import { acceptPromptKind } from '@/lib/guest-seat'
import { dueAtDoor, rupees } from '@/lib/door-entry-payment'
import { bookingPeople } from '@/lib/checkin-counts'
import { TicketQrButton, type TicketQrCopy } from '@/components/TicketQrFullscreen'
import { istClock } from '@/lib/door-release'
import RefundPolicyLink from '@/components/RefundPolicyLink'

// BUG-2610-012 - a confirmed ticket's actions (Download PDF / Message
// Organiser / Cancel ticket): full-width buttons stacked under the QR,
// each label on one line. minHeight is the 44px tap target, built from
// the space scale.
const ACTION_STYLE: React.CSSProperties = {
  whiteSpace: 'nowrap',
  minHeight: 'calc(var(--afa-space-40px) + var(--afa-space-1))',
}

// Mobile Redesign Phase 4a (GEN-2609-006) - real, scannable QR rather
// than the Figma mock's decorative QrIcon glyph. Encodes the raw
// booking ID, same convention as the PDF ticket's QR (src/lib/ticket-
// pdf.ts) - "not signed, not tokenized... a check-in scanner can trust
// it as-is" per that file's own comment, so this is the exact value a
// future scanner will expect, not a lookalike placeholder that would
// fail if someone actually tried to scan a phone screen at a door.
// B7 item 3 - a white quiet zone of 4 modules is drawn into the image
// (it was margin 0 on a dark card, which phone scanners failed to read).
// e2e/ticket-qr.spec.ts reads the symbol inside this margin.
// B7 FIX-2 (Hitesh, 23 Dec) - the QR is a button: tap to open it full
// screen (src/components/TicketQrFullscreen.tsx).
function qrCopy(tr: Dictionary): TicketQrCopy {
  return {
    admitN: tr.ticketsPage.qrAdmitN,
    guestAdmit: tr.ticketsPage.qrGuestAdmit,
    tapToEnlarge: tr.ticketsPage.qrTapToEnlarge,
    openLabel: tr.ticketsPage.qrOpenLabel,
    closeLabel: tr.ticketsPage.qrCloseLabel,
  }
}

// B7 FIX-1 (Hitesh, 23 Dec) - "₹1,000 for 2 seats is due at the door.
// Whoever enters first pays for everyone." on guest card, accept question
// and buyer ticket.
function doorNote(d: { amount: number; seats: number } | null | undefined, tr: Dictionary, lead = ''): string {
  if (!d) return ''
  return lead + tr.ticketsPage.dueAtDoorNote.replace('{amount}', rupees(d.amount)).replace('{n}', String(d.seats))
}

// Companion Tagging Phase 1 (reputation epic §7) - tags where the
// logged-in user is the one being tagged, awaiting their response.
interface PendingCompanionTag {
  id: string
  taggedBy: { id: string; name: string; displayName: string | null }
  booking: { id: string; event: { id: string; title: string; date: string; startTime: string } }
  // B7 FIX-1 - pay at the door: the whole booking is due from whoever enters first.
  dueAtDoor?: { amount: number; seats: number } | null
}

// BUG-2608-033 - same shape as PendingCompanionTag plus venue, for the
// "you're going as a guest" ticket-like cards below. A confirmed
// companion never has a Booking of their own, so this is intentionally
// not a BookingItem - no seats/price/PDF, just enough to show they're
// going.
interface AcceptedCompanionTag {
  id: string
  // B3 C1 - the guest's own admit-1 code (QR + guest ref).
  guestCode?: string | null
  dueAtDoor?: { amount: number; seats: number } | null
  taggedBy: { id: string; name: string; displayName: string | null }
  booking: {
    id: string
    event: {
      id: string
      title: string
      date: string
      startTime: string
      venue: { name: string; city: string } | null
      // B7 item 4 - the venue was cancelled; the old one is hidden.
      venueLost?: boolean
    }
  }
}

interface BookingItem {
  id: string
  seats: Record<string, number>
  entryPaidAt?: string | null
  // Batch 2 (24 Dec) - paid at the door, or the buyer / a guest already in.
  usedAtDoor?: boolean
  // Batch 3 item 2 - when unpaid pay-at-door seats are released (null = not this booking).
  doorRelease?: { at: string; late: boolean } | null
  seatLabels?: string[]
  tierNames?: string[]
  totalAmount: number
  bookingFeeAmount: number
  status: string
  expiresAt: string | null
  createdAt: string
  cancelledAt: string | null
  refundAmount: number | null
  // R2 fix (22 Dec) - owed Razorpay OAuth refund (null = none recorded).
  refundInfo?: { refundStatus: string | null; refundOwedPaise: number | null; refundedPaise: number | null } | null
  // FEAT-2608-006 - already returned by /api/bookings/my (Booking is a
  // full-scalar `include`, not a `select`), just never surfaced in the
  // UI before. Used to split the Past section into attended/missed.
  checkedInAt: string | null
  // D1 - pay at entry + attendance (scalars from /api/bookings/my).
  paymentMethod?: string
  attendance?: string
  // GEN-2612-022 - UPI direct: set when the audience tapped "I've paid".
  upiPaidMarkedAt?: string | null
  // Mobile Redesign Phase 4a (GEN-2609-006) - same story as checkedInAt
  // above: /api/bookings/my's `include` already returns this scalar,
  // it just had no client-side field to land in before this restyle's
  // ticket-code caption needed it. No API or schema change.
  ticketCode: string | null
  // Session 65 (Hitesh feedback) - who's tagged on this booking + their
  // response status, same PENDING/ACCEPTED/DECLINED shape as checkout.
  companionTags: {
    id: string
    status: 'PENDING' | 'ACCEPTED' | 'DECLINED'
    taggedUser: { id: string; name: string; displayName: string | null }
  }[]
  event: {
    id: string
    title: string
    date: string
    startTime: string
    organiser?: { orgName: string } | null
    // Mobile Redesign Phase 4a (GEN-2609-006) - both already present in
    // /api/bookings/my's response (event is a full-scalar `include`),
    // just newly typed/surfaced here for the restyled poster header.
    type: string
    posterImage: string | null
    venue: { name: string; city: string } | null
    /** B5 (23 Dec) - venue cancelled, organiser finding a new one. */
    venueLost?: boolean
  }
  /** B4 (23 Dec) - venue lost or moved: full refund (fee included) on offer. */
  venueChangeRefund?: { kind: 'venue_lost' | 'venue_moved' | 'schedule_changed'; amount: number; until?: string } | null
}

// BUG-2609-086 - the Cancel button's tooltip. Same helper as the refund
// API (src/lib/refund-policy.ts); the cancel sheet itself shows the
// server's own numbers (GET /api/bookings/[id] refundPreview).
//
// Feedback (31 Jul, Hitesh device test) - a past event says so, rather
// than "No refund - less than 7 days out" (and see isPastEvent below,
// which hides the button entirely for this case).
function previewRefund(b: BookingItem, tr: Dictionary): { amount: number; label: string } {
  const p = computeRefund(b, refundStartInstant(b.event.date, b.event.startTime), new Date())
  const amount = p.refund.toLocaleString('en-IN')
  switch (p.tier) {
    case 'past': return { amount: 0, label: tr.ticketsPage.refundEventHappened }
    case 'free': return { amount: 0, label: tr.ticketsPage.refundFreeTicket }
    case 'atEntry': return { amount: 0, label: tr.ticketsPage.refundNothingPaidAtEntry }
    case 'full': return { amount: p.refund, label: tr.refundRule.ticketFullTemplate.replace('{amount}', amount) }
    default: return { amount: 0, label: tr.refundRule.noRefundLine }
  }
}


// The cancel sheet's body: paid, refund (with its rule) and, when the tier
// keeps it, the booking fee - three separate lines.
// BUG-2612-053 - a pay-at-entry or free ticket never claims a payment or a
// refund: one line says nothing was paid and the seats are released.
function RefundLines({ p, tr, seats }: { p: RefundPreview; tr: Dictionary; seats: number }) {
  const copy = cancelSheetCopy(p)
  const lines = cancelSheetLines(p)
  if (copy !== 'refund') {
    const seatsText = seats === 1 ? tr.ticketsPage.cancelSheetSeatsOne : tr.ticketsPage.cancelSheetSeatsMany.replace('{count}', String(seats))
    const line = (copy === 'atEntry' ? tr.ticketsPage.cancelSheetNothingPaidAtEntry : tr.ticketsPage.cancelSheetNothingPaidFree).replace('{seats}', seatsText)
    const freeRow: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 'var(--afa-space-3)', padding: 'var(--afa-space-2) 0', borderBottom: '1px solid var(--afa-border-resting)', marginBottom: 'var(--afa-space-3)' }
    return (
      <div data-afa-refund-lines data-afa-cancel-copy={copy}>
        {lines.includes('paid') && (
          // A FREE ticket keeps its Paid line, reading "Free" (never ₹0).
          <div style={freeRow} data-afa-refund-line="paid">
            <span>{tr.ticketsPage.cancelSheetPaidLabel}</span>
            <span style={{ color: 'var(--afa-text-primary)', fontWeight: 600 }}>{tr.eventDetailPage.freeAmount}</span>
          </div>
        )}
        <p style={{ margin: 0 }} data-afa-refund-line="nothing-paid">{line}</p>
        <p style={{ margin: 'var(--afa-space-3) 0 0', fontSize: 'var(--afa-text-small)' }}>{tr.ticketsPage.cancelSheetNoUndo}</p>
      </div>
    )
  }
  const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`
  // One 7-day rule (24 Dec 2026) - full at 7+ India days, else a clear
  // "No refund" line (never nothing).
  const rule = p.tier === 'full' ? tr.refundRule.ruleFull : p.tier === 'under7' ? tr.refundRule.noRefundLine : null
  const row: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 'var(--afa-space-3)', padding: 'var(--afa-space-2) 0', borderBottom: '1px solid var(--afa-border-resting)' }
  return (
    <div data-afa-refund-lines data-afa-cancel-copy="refund">
      <div style={row} data-afa-refund-line="paid">
        <span>{tr.ticketsPage.cancelSheetPaidLabel}</span>
        <span style={{ color: 'var(--afa-text-primary)', fontWeight: 600 }}>{p.paid > 0 ? rupees(p.paid) : tr.eventDetailPage.freeAmount}</span>
      </div>
      <div style={row} data-afa-refund-line="refund">
        <span>
          {tr.ticketsPage.cancelSheetRefundLabel}
          {rule && <span style={{ display: 'block', fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-muted)' }}>{rule}</span>}
        </span>
        <span style={{ color: 'var(--afa-text-primary)', fontWeight: 600 }}>{rupees(p.refund)}</span>
      </div>
      {p.feeWithheld && (
        <div style={row} data-afa-refund-line="fee">
          <span>{tr.ticketsPage.cancelSheetFeeLineTemplate.replace('{amount}', p.bookingFee.toLocaleString('en-IN'))}</span>
        </div>
      )}
      <p style={{ margin: 'var(--afa-space-3) 0 0', fontSize: 'var(--afa-text-small)' }}>{tr.ticketsPage.cancelSheetNoUndo}</p>
      <RefundPolicyLink />
    </div>
  )
}

function eventStartInstant(b: BookingItem): Date {
  return refundStartInstant(b.event.date, b.event.startTime)
}

// Same past-event check as the server's block in PATCH /api/bookings/[id]
// - used to hide the Cancel button outright rather than show it and
// reject on click.
function isPastEvent(b: BookingItem): boolean {
  return eventStartInstant(b).getTime() <= Date.now()
}

// FEAT-2608-006 - date-based sections (Today / This weekend / Upcoming /
// Past) instead of one flat list. "This weekend" means the next Sat or
// Sun within the coming 7 days - matches how people actually think about
// "this weekend" rather than a fixed Mon-Sun calendar week.
// B6 item 6 - cancelled/refunded tickets go to their own section
// (src/lib/ticket-sections.ts).
function getSection(b: BookingItem): TicketSection {
  return ticketSection(eventStartInstant(b), effectiveStatus(b))
}

const STATUS_STYLE: Record<string, { bg: string; color: string }> = {
  PENDING: STATUS_TONE.gold,
  EXPIRED: STATUS_TONE.muted,
  CONFIRMED: STATUS_TONE.sage,
  CANCELLED: STATUS_TONE.error,
  REFUNDED: STATUS_TONE.muted,
}

// GEN-2609-068 - v6 redesign's status chip is icon + label, not
// color-only (task item 1). One icon per effective status, reusing
// EventIcons.tsx's new Check/Clock/Ban/Refund icons rather than the
// Figma export's own inlined glyphs.
const STATUS_ICON: Record<string, React.ComponentType<{ style?: React.CSSProperties }>> = {
  PENDING: ClockIcon,
  EXPIRED: ClockIcon,
  CONFIRMED: CheckIcon,
  CANCELLED: BanIcon,
  REFUNDED: RefundIcon,
}

// A booking's display status can differ from its DB status: an expired
// PENDING is functionally dead even though the row still says PENDING.
function effectiveStatus(b: BookingItem): string {
  if (b.status === 'PENDING' && b.expiresAt && new Date(b.expiresAt) < new Date()) {
    return 'EXPIRED'
  }
  return b.status
}

// GEN-2609-068 - the redesigned "ticket stub" row's real-data mapping.
// Booking has no single "tier" field - `seats` is a tier/section name ->
// qty record (multi-tier bookings are real, e.g. 2 VIP + 1 General), and
// `seatLabels` is only populated for numbered-seat venues. Tier shows
// the section name(s); Qty prefers the actual seat count (seatLabels)
// when the venue is numbered, falling back to summed `seats` quantities
// otherwise; Ref is the same ticketCode already shown elsewhere on this
// page. StubRow's own `whiteSpace: nowrap` + ellipsis handles a long
// multi-tier name list without needing truncation logic here.
function ticketQty(b: BookingItem): number {
  return b.seatLabels && b.seatLabels.length > 0 ? b.seatLabels.length : Object.values(b.seats).reduce((sum, n) => sum + n, 0)
}

function stubCells(b: BookingItem, tr: Dictionary) {
  // BUG-2610-003 - from the API: section names, or a numbered booking's seat tiers.
  const tierNames = b.tierNames ?? Object.keys(b.seats)
  const qty = ticketQty(b)
  return [
    { label: tr.ticketsPage.stubTierLabel, value: tierNames.length > 0 ? tierNames.join(', ') : '—' },
    { label: tr.ticketsPage.stubQtyLabel, value: qty || '—', align: 'center' as const },
    { label: tr.ticketsPage.stubRefLabel, value: b.ticketCode || '—', align: 'right' as const },
  ]
}

// GEN-2609-068 - shared 10px mono/uppercase/amber section-header
// treatment (page kicker + "Today"/"This weekend"/etc.), collapsing
// what the v6 mockup drew as 3 near-duplicate micro-label sizes down to
// exactly 2 roles across this page - this is the section-level role: a
// rule line after the label, reused across all 4 real date-based
// sections (this page's actual grouping, kept as the more useful real
// logic rather than the mock's simpler confirmed/pending/past split -
// see docs/design.md's GEN-2609-068 entry).
function SectionLabel({ label }: { label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-3)', marginBottom: 'var(--afa-space-3)' }}>
      <p data-afa-tickets-section-heading style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.18em', color: 'var(--afa-amber)', whiteSpace: 'nowrap' }}>{label}</p>
      <div style={{ height: 1, flex: 1, background: 'var(--afa-tint-08)' }} />
    </div>
  )
}

// GEN-2609-068 - the CONFIRMED-only perforated divider, matching the
// v6 mockup's "torn ticket stub" visual. The punch-circles use
// --afa-surface-page (the real PAGE background) against a card that
// sits on --afa-surface-raised, the same page/card relationship the
// mockup's own #141414-on-#1F1F1F pairing relied on to read as an
// actual cutout rather than a plain dashed line.
function PerfDivider() {
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <div style={{ position: 'absolute', left: -12, width: 20, height: 20, borderRadius: '50%', background: 'var(--afa-surface-page)' }} />
      <div style={{ flex: 1, borderTop: '1px dashed var(--afa-tint-12)' }} />
      <div style={{ position: 'absolute', right: -12, width: 20, height: 20, borderRadius: '50%', background: 'var(--afa-surface-page)' }} />
    </div>
  )
}

// BUG-2610-001 - a saved offline ticket back in the card's shape: always
// CONFIRMED (only those are saved), no amounts, no poster (a remote image).
function offlineToBooking(t: OfflineTicket): BookingItem {
  return {
    id: t.id,
    seats: { [t.tierNames.join(', ') || '-']: t.qty },
    tierNames: t.tierNames,
    totalAmount: 0,
    bookingFeeAmount: 0,
    status: 'CONFIRMED',
    expiresAt: null,
    createdAt: '',
    cancelledAt: null,
    refundAmount: null,
    checkedInAt: t.checkedInAt,
    ticketCode: t.ticketCode,
    companionTags: [],
    event: { ...t.event, posterImage: null },
  }
}

// BUG-2610-001 - "no network" as opposed to "signed out". Offline, the
// next-auth session fetch fails and useSession reports unauthenticated,
// exactly like a real sign-out; a failed request (TypeError, no response
// at all) is what tells them apart. /api is never served from the SW cache.
async function isNetworkDown(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  try {
    await fetch('/api/auth/session', { cache: 'no-store' })
    return false
  } catch {
    return true
  }
}

export default function MyTicketsPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const { t: tr, locale } = useLocale()
  const [bookings, setBookings] = useState<BookingItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [checkingRefund, setCheckingRefund] = useState<string | null>(null)
  const [keptAfterVenueChange, setKeptAfterVenueChange] = useState<Set<string>>(new Set())
  const confirm = useConfirm()
  const [pendingTags, setPendingTags] = useState<PendingCompanionTag[]>([])
  const [acceptedTags, setAcceptedTags] = useState<AcceptedCompanionTag[]>([])
  const [respondingTag, setRespondingTag] = useState<string | null>(null)
  // B3 A2 - tags refused because you already have a ticket: only Decline is offered.
  const [hasSeatTags, setHasSeatTags] = useState<Set<string>>(new Set())
  // BUG-2612-029 - the booking whose "Tag friends" panel is open.
  const [taggingBooking, setTaggingBooking] = useState<string | null>(null)
  // BUG-2610-001 - set when the network is down: the saved snapshot for
  // the last signed-in user on this device, or null if there is none.
  const [offline, setOffline] = useState<{ snapshot: OfflineTicketsSnapshot | null } | null>(null)
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null
  const showOffline = (forUserId: string | null) => {
    setOffline({ snapshot: readOfflineTickets(forUserId) })
    setLoading(false)
  }
  // Mobile Redesign Phase 4a (GEN-2609-006) - click-guarded card
  // navigation, same pattern as EventCard/events/page.tsx's
  // navigatingId + useTransition (see that file's comment: without the
  // guard, a slow first render reads as "nothing happened" and repeat
  // clicks fire duplicate navigations).
  const [, startTransition] = useTransition()
  const [navigatingId, setNavigatingId] = useState<string | null>(null)
  const goToEvent = (id: string) => {
    if (navigatingId) return
    setNavigatingId(id)
    startTransition(() => {
      router.push(`/events/${id}`)
    })
  }

  // BUG-2610-001 - signed out while online still goes to /login; with no
  // network it shows the saved tickets instead.
  useEffect(() => {
    if (status !== 'unauthenticated') return
    let cancelled = false
    isNetworkDown().then((down) => {
      if (cancelled) return
      if (down) showOffline(lastSignedInUserId())
      else router.push('/login')
    })
    return () => {
      cancelled = true
    }
  }, [status, router])

  const load = async () => {
    try {
      let res: Response
      try {
        res = await fetch('/api/bookings/my')
      } catch {
        // BUG-2610-001 - no network (not a 401): the saved tickets.
        showOffline(userId)
        return
      }
      if (!res.ok) throw new Error(tr.ticketsPage.failedToLoadFallback)
      const data = await res.json()
      setBookings(data)
      setOffline(null)
      if (userId) {
        saveOfflineTickets(userId, data)
        // Reopened 13 Oct - the page itself kept offline too, however
        // the user got here (a tab tap never caches its HTML).
        requestOfflineShell('/tickets/')
      }
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const loadPendingTags = async () => {
    try {
      const res = await fetch('/api/companions/mine')
      if (!res.ok) return
      const data = await res.json()
      setPendingTags(data.tags || [])
    } catch {
      // Non-critical - the rest of the page still works.
    }
  }

  // BUG-2608-033 - separate fetch (rather than folding into
  // loadPendingTags) since it's a genuinely different list with its own
  // card treatment below, not more pending-inbox items.
  const loadAcceptedTags = async () => {
    try {
      const res = await fetch('/api/companions/mine?status=ACCEPTED')
      if (!res.ok) return
      const data = await res.json()
      setAcceptedTags(data.tags || [])
    } catch {
      // Non-critical - the rest of the page still works.
    }
  }

  useEffect(() => {
    if (session?.user) {
      load()
      loadPendingTags()
      loadAcceptedTags()
    }
  }, [session])

  // BUG-2610-001 (reopened 13 Oct) - losing signal with the page open
  // switches to the saved view (no actions that need the network);
  // getting it back refetches and returns to the live page.
  useEffect(() => {
    const goOffline = () => showOffline(userId ?? lastSignedInUserId())
    const goOnline = () => {
      if (!userId) {
        // Opened offline, so there is no session yet: start over online.
        window.location.reload()
        return
      }
      load()
      loadPendingTags()
      loadAcceptedTags()
    }
    window.addEventListener('offline', goOffline)
    window.addEventListener('online', goOnline)
    return () => {
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online', goOnline)
    }
  }, [userId])

  const respondToTag = async (tagId: string, accept: boolean) => {
    // BUG-2612-035 - confirm / decline a companion tag asks first, naming who tagged you and the event.
    const tag = pendingTags.find((t) => t.id === tagId)
    if (tag && !(await confirm(localisedConfirm(
      accept ? 'accept' : 'decline',
      // B3 B3 - "Are you going...?" before the show; "Confirm you went" only after it.
      accept ? (acceptPromptKind(tag.booking.event.date) === 'going' ? tr.ticketsPage.acceptGoingTemplate : tr.common.confirmAcceptTag) + doorNote(tag.dueAtDoor, tr, ' ') : tr.common.confirmDeclineTag,
      { name: tag.taggedBy.displayName || tag.taggedBy.name, target: tag.booking.event.title },
      accept ? tr.ticketsPage.confirmButton : tr.ticketsPage.declineButton,
    )))) return
    setRespondingTag(tagId)
    try {
      const res = await fetch(`/api/companions/${tagId}/respond`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accept }),
      })
      if (res.ok) {
        setPendingTags((prev) => prev.filter((t) => t.id !== tagId))
        // Accepting moves it straight into the "going as a guest" list
        // below - refetch rather than guess-shape the item locally,
        // this list is small and infrequent so the extra round trip is
        // cheap.
        if (accept) loadAcceptedTags()
      } else if (res.status === 409) {
        const j = await res.json().catch(() => ({}))
        if (j?.code === 'HAS_SEAT') {
          setHasSeatTags((prev) => new Set(prev).add(tagId))
          setError(tr.ticketsPage.alreadyHaveTicket)
        } else {
          setPendingTags((prev) => prev.filter((t) => t.id !== tagId))
          if (j?.error) setError(j.error)
        }
      }
    } finally {
      setRespondingTag(null)
    }
  }

  // B4 (23 Dec) - venue lost or moved: the holder leaves with a full refund
  // (fee included), reason venue_changed. Not the buyer-cancel tiers.
  const venueChangeRefund = async (b: BookingItem) => {
    if (!b.venueChangeRefund) return
    setCancelling(b.id)
    setError('')
    try {
      // B4 part 2 - a date/time/city change records its own reason.
      const reason = b.venueChangeRefund.kind === 'schedule_changed' ? 'schedule_changed' : 'venue_changed'
      const res = await fetch(`/api/bookings/${b.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || tr.ticketsPage.failedToCancelFallback)
      }
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tr.ticketsPage.failedToCancelFallback)
    } finally {
      setCancelling(null)
    }
  }

  // B4 part 2 - "Keep my ticket" after a date/time/city change is stored
  // (the new start and city become agreed); a venue change keeps it local.
  const keepAfterChange = async (b: BookingItem) => {
    if (b.venueChangeRefund?.kind === 'schedule_changed') {
      const res = await fetch(`/api/bookings/${b.id}/keep-schedule`, { method: 'POST' }).catch(() => null)
      if (!res || !res.ok) {
        setError(tr.ticketsPage.failedToCancelFallback)
        return
      }
    }
    setKeptAfterVenueChange((s) => new Set(s).add(b.id))
  }

  const offerRefundLabel = (o: NonNullable<BookingItem['venueChangeRefund']>) =>
    o.amount > 0 ? tr.ticketsPage.venueChangeRefundTemplate.replace('{amount}', o.amount.toLocaleString('en-IN')) : tr.ticketsPage.cantMakeIt

  const cancelBooking = async (b: BookingItem) => {
    // B4 part 2 - while the full refund offer is open, the cancel sheet
    // shows the offer instead of the normal tiers.
    if (b.status === 'CONFIRMED' && b.venueChangeRefund && !keptAfterVenueChange.has(b.id)) {
      const label = offerRefundLabel(b.venueChangeRefund)
      const ok = await confirm({
        title: label,
        body: b.venueChangeRefund.until ? tr.ticketsPage.scheduleChangeNoteTemplate.replace('{time}', formatDate(b.venueChangeRefund.until, 'dateTime', locale)) : undefined,
        confirmLabel: label,
        cancelLabel: tr.ticketsPage.venueChangeKeep,
      })
      if (ok) await venueChangeRefund(b)
      return
    }
    let shownRefund: number | null = null
    if (b.status === 'CONFIRMED') {
      if (isPastEvent(b)) {
        setError(tr.ticketsPage.eventAlreadyHappenedCancelError)
        return
      }
      // BUG-2609-086 - the server's own refund numbers, not a recomputed copy.
      setCheckingRefund(b.id)
      let preview: RefundPreview | null = null
      try {
        const res = await fetch(`/api/bookings/${b.id}`)
        if (res.ok) preview = (await res.json()).booking?.refundPreview ?? null
      } catch {}
      setCheckingRefund(null)
      if (!preview) {
        setError(tr.ticketsPage.cancelSheetLoadFailed)
        return
      }
      const ok = await confirm({
        title: tr.ticketsPage.cancelSheetTitle,
        body: <RefundLines p={preview} tr={tr} seats={ticketQty(b)} />,
        confirmLabel: tr.ticketsPage.cancelTicketButton,
        cancelLabel: tr.ticketsPage.cancelSheetKeep,
        destructive: true,
      })
      if (!ok) return
      shownRefund = preview.refund
    }
    setCancelling(b.id)
    setError('')
    try {
      // Item 6 - send the refund the popup showed; a 409 REFUND_CHANGED
      // (midnight passed) cancels nothing and shows the new amount.
      const res = await fetch(`/api/bookings/${b.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(shownRefund === null ? {} : { expectedRefund: shownRefund }),
      })
      if (!res.ok) {
        const data = await res.json()
        if (data?.reason === REFUND_CHANGED_REASON) throw new Error(`${tr.refundRule.refundChanged} (₹${Number(data.refund ?? 0).toLocaleString('en-IN')})`)
        throw new Error(data.error || tr.ticketsPage.failedToCancelFallback)
      }
      await load()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setCancelling(null)
    }
  }

  if (offline) return renderOffline(offline.snapshot)
  if (status === 'loading' || loading) return (<><SiteNav /><BrandLoader /></>)
  if (!session) return <SiteNav />

  // BUG-2610-018 - an expired unpaid hold is not a ticket: no card, at
  // most one compact "Unfinished checkout" row (src/lib/unfinished-checkout.ts).
  const { tickets, unfinished } = splitUnfinishedCheckouts(bookings)

  return (
    <>
      <SiteNav />
      <DashboardShell>
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-page)', fontFamily: 'var(--font-sans)' }}>
        <style>{`
          .afa-tickets-grid { display: grid; grid-template-columns: 1fr; gap: var(--afa-space-4); }
          @media (min-width: 640px) { .afa-tickets-grid { grid-template-columns: 1fr 1fr; } }
        `}</style>
        <div style={{ maxWidth: '800px', padding: 'var(--afa-space-48px) var(--afa-space-6)' }}>
          <p style={{ margin: '0 0 var(--afa-space-6px)', fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.2em', color: 'var(--afa-amber)' }}>
            {tr.ticketsPage.pageKicker}
          </p>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-page-title-lg)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-2)' }}>
            {tr.ticketsPage.pageTitle}
          </h1>
          {/* QA walkthrough 30 Nov 2026 - "Reserved bookings need to be paid..." is
              about online checkout holds; it contradicted confirmed pay-at-entry
              tickets, so it is visible only while an unpaid online reservation is
              live. Otherwise it keeps its space (visibility hidden, aria-hidden) so
              the page layout - and the ticket screenshot baselines - never shift. */}
          {(() => {
            const hasUnpaidHold = bookings.some((b) => effectiveStatus(b) === 'PENDING')
            return (
              <p
                data-afa-tickets-subtitle
                aria-hidden={hasUnpaidHold ? undefined : true}
                style={{ fontSize: 'var(--afa-text-body-lg)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-32px)', visibility: hasUnpaidHold ? 'visible' : 'hidden' }}
              >
                {tr.ticketsPage.pageSubtitle}
              </p>
            )
          })()}

          {error && (
            <ErrorBanner style={{ marginBottom: 'var(--afa-space-5)' }}>{error}</ErrorBanner>
          )}

          {/* Companion Tagging Phase 1 (reputation epic §7) - "you've been
              tagged" inbox. Sits above the ticket list since it needs a
              response, unlike the tickets below which are just informational. */}
          {pendingTags.length > 0 && (
            <div style={{ marginBottom: 'var(--afa-space-6)' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-10px)' }}>
                {tr.ticketsPage.youveBeenTagged}
              </h2>
              {pendingTags.map((t) => (
                <div key={t.id} style={{ background: 'var(--afa-surface-raised)', border: `1px solid ${FILL_SOLID_BORDER_TINT}`, borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-14px) var(--afa-space-4)', marginBottom: 'var(--afa-space-10px)' }}>
                  <p style={{ fontSize: 'var(--afa-text-body)', margin: '0 0 var(--afa-space-10px)' }}>
                    <strong>{t.taggedBy.displayName || t.taggedBy.name}</strong>{' '}
                    {tr.ticketsPage.taggedYouAsCompanionForTemplate
                      .replace('{event}', t.booking.event.title)
                      .replace('{date}', formatDate(t.booking.event.date, 'short', locale))}
                  </p>
                  {hasSeatTags.has(t.id) && (
                    <p data-afa-tag-has-seat style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.75, margin: '0 0 var(--afa-space-10px)' }}>
                      {tr.ticketsPage.alreadyHaveTicket}
                    </p>
                  )}
                  <div style={{ display: 'flex', gap: 'var(--afa-space-2)' }}>
                    {!hasSeatTags.has(t.id) && (
                    <Button
                      variant="outline-accent"
                      size="sm"
                      fullWidth={false}
                      onClick={() => respondToTag(t.id, true)}
                      disabled={respondingTag === t.id}
                    >
                      {respondingTag === t.id ? tr.ticketsPage.confirmingEllipsis : tr.ticketsPage.confirmButton}
                    </Button>
                    )}
                    <Button
                      variant="outline-neutral"
                      size="sm"
                      fullWidth={false}
                      onClick={() => respondToTag(t.id, false)}
                      disabled={respondingTag === t.id}
                    >
                      {tr.ticketsPage.declineButton}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* BUG-2608-033 - confirmed companion tags rendered as their
              own ticket-like cards. Deliberately lighter than the real
              booking cards below (no price, no seat labels, no PDF
              download) - a companion never has a Booking of their own,
              so this shows only what's actually true: they're confirmed
              to attend as someone else's guest. */}
          {acceptedTags.length > 0 && (
            <div data-afa-guest-seats style={{ marginBottom: 'var(--afa-space-6)' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-10px)' }}>
                {tr.ticketsPage.youreGoingAsGuest}
              </h2>
              {acceptedTags.map((t) => (
                <div key={t.id} style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-5) 22px', marginBottom: 'var(--afa-space-14px)', border: '1px solid var(--afa-tint-08)' }}>{/* token-ok(spacing-literal): 22px used under 10 times, no exact token (GEN-2609-107) */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--afa-space-2)' }}>
                    <Link href={`/events/${t.booking.event.id}`} style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 600, color: 'var(--afa-text-primary)', textDecoration: 'none' }}>
                      {t.booking.event.title}
                    </Link>
                    <Badge variant="status-compact" tone={STATUS_TONE.sage}>
                      {tr.ticketsPage.companionConfirmedPill}
                    </Badge>
                  </div>
                  <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6, margin: '0 0 var(--afa-space-10px)' }}>
                    {formatDate(t.booking.event.date, 'medium', locale)} · {t.booking.event.startTime}
                    {t.booking.event.venueLost
                      ? <span data-afa-guest-venue-change style={{ fontWeight: 600 }}> · {tr.eventsPage.venueChangeInProgress}</span>
                      : t.booking.event.venue && <> · {t.booking.event.venue.name}, {t.booking.event.venue.city}</>}
                  </p>
                  <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.65, margin: 0 }}>
                    {tr.ticketsPage.guestOfTemplate.replace('{name}', t.taggedBy.displayName || t.taggedBy.name)}
                  </p>
                  {t.dueAtDoor && (
                    <p data-afa-guest-due-at-door style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', fontWeight: 600, margin: 'var(--afa-space-6px) 0 0' }}>
                      {doorNote(t.dueAtDoor, tr)}
                    </p>
                  )}
                  {/* B3 C2 - the guest's own ticket: QR, guest ref, PDF. The buyer's ticket is unchanged. */}
                  {t.guestCode && (
                    <div data-afa-guest-ticket={t.id} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--afa-space-14px)', marginTop: 'var(--afa-space-3)' }}>
                      <TicketQrButton value={t.guestCode} size={140} copy={qrCopy(tr)} ticket={{ kind: 'guest', eventTitle: t.booking.event.title, host: t.taggedBy.displayName || t.taggedBy.name, ref: t.guestCode }} />
                      <div style={{ minWidth: 0 }}>
                        <p style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--afa-text-muted)' }}>
                          {tr.ticketsPage.guestRefLabel}
                        </p>
                        <p data-afa-guest-code style={{ margin: 'var(--afa-space-2px) 0 var(--afa-space-2)', fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                          {t.guestCode}
                        </p>
                        <a href={`/api/companions/${t.id}/ticket`} data-afa-guest-pdf style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-amber)', fontWeight: 600 }}>
                          {tr.ticketsPage.downloadPdfShort}
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {unfinished.length > 0 && (
            <div data-afa-unfinished-checkouts style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)', marginBottom: 'var(--afa-space-6)' }}>
              {unfinished.map((b) => (
                <div
                  key={b.id}
                  data-afa-unfinished-checkout={b.id}
                  style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-3)', padding: 'var(--afa-space-10px) var(--afa-space-14px)', background: 'var(--afa-surface-raised)', border: '1px solid var(--afa-tint-08)', borderRadius: 'var(--afa-radius-lg)' }}
                >
                  <ClockIcon style={{ width: 14, height: 14, color: 'var(--afa-text-muted)', flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--afa-text-muted)' }}>
                      {tr.ticketsPage.unfinishedCheckoutLabel}
                    </p>
                    <p style={{ margin: 'var(--afa-space-2px) 0 0', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {b.event.title} · <span data-afa-unfinished-date>{formatDate(b.event.date, 'short', locale)}</span>
                    </p>
                  </div>
                  <Link href={`/events/${b.event.id}`} style={{ flexShrink: 0, fontSize: 'var(--afa-text-ui)', color: 'var(--afa-amber)', fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {tr.ticketsPage.bookAgainLink}
                  </Link>
                </div>
              ))}
            </div>
          )}

          {tickets.length === 0 && acceptedTags.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--afa-space-4)', padding: 'var(--afa-space-64px) var(--afa-space-32px)', textAlign: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 64, height: 64, borderRadius: 'var(--afa-radius-xl)', border: '1px solid var(--afa-tint-08)', background: 'var(--afa-surface-raised)' }}>
                <TicketIcon style={{ width: 28, height: 28, color: 'var(--afa-text-muted)' }} />
              </div>
              <div>
                <p style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', color: 'var(--afa-text-primary)', opacity: 0.85 }}>{tr.ticketsPage.emptyTitle}</p>
                <p style={{ margin: 'var(--afa-space-6px) 0 0', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>{tr.ticketsPage.emptyDescription}</p>
                <Link href="/events" style={{ display: 'inline-block', marginTop: 'var(--afa-space-14px)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-amber)', fontWeight: 600 }}>
                  {tr.ticketsPage.browseEventsLink}
                </Link>
              </div>
            </div>
          ) : (
            TICKET_SECTION_ORDER.map((section) => {
              const items = tickets.filter((b) => getSection(b) === section)
              if (items.length === 0) return null
              const heading = {
                today: tr.ticketsPage.sectionToday,
                weekend: tr.ticketsPage.sectionThisWeekend,
                upcoming: tr.ticketsPage.sectionUpcoming,
                past: tr.ticketsPage.sectionPast,
                cancelled: tr.ticketsPage.sectionCancelled,
              }[section]
              return (
                <div key={section} style={{ marginBottom: 'var(--afa-space-28px)' }}>
                  <SectionLabel label={heading} />
                  <div className="afa-tickets-grid">
                    {items.map((b) => renderCard(b))}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </main>
      </DashboardShell>
    </>
  )

  // BUG-2610-001 - My Tickets with no network: a banner, then the saved
  // tickets (QR drawn on the device by TicketQrButton, no request) or, with no
  // snapshot, how to get one. Never a redirect to /login.
  function renderOffline(snapshot: OfflineTicketsSnapshot | null) {
    const savedAt = snapshot ? formatDate(snapshot.savedAt, 'dateTime', locale) : ''
    return (
      <>
        <SiteNav />
        <DashboardShell>
        <main data-afa-offline-tickets style={{ minHeight: '100vh', background: 'var(--afa-surface-page)', fontFamily: 'var(--font-sans)' }}>
          <style>{`
            .afa-tickets-grid { display: grid; grid-template-columns: 1fr; gap: var(--afa-space-4); }
            @media (min-width: 640px) { .afa-tickets-grid { grid-template-columns: 1fr 1fr; } }
          `}</style>
          <div style={{ maxWidth: '800px', padding: 'var(--afa-space-48px) var(--afa-space-6)' }}>
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-page-title-lg)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-4)' }}>
              {tr.ticketsPage.pageTitle}
            </h1>
            {snapshot ? (
              <>
                <p
                  role="status"
                  data-afa-offline-banner
                  style={{ margin: '0 0 var(--afa-space-6)', padding: 'var(--afa-space-10px) var(--afa-space-14px)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', background: 'var(--afa-surface-raised)', border: '1px solid var(--afa-tint-10)', borderRadius: 'var(--afa-radius-lg)' }}
                >
                  {tr.ticketsPage.offlineBannerTemplate.replace('{savedAt}', savedAt)}
                </p>
                {snapshot.tickets.length === 0 ? (
                  <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' }}>{tr.ticketsPage.emptyTitle}</p>
                ) : (
                  <div className="afa-tickets-grid">
                    {snapshot.tickets.map((t) => renderCard(offlineToBooking(t), true))}
                  </div>
                )}
              </>
            ) : (
              <div role="status" data-afa-offline-empty style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--afa-space-4)', padding: 'var(--afa-space-48px) var(--afa-space-6)', textAlign: 'center' }}>
                <TicketIcon style={{ width: 28, height: 28, color: 'var(--afa-text-muted)' }} />
                <p style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', color: 'var(--afa-text-primary)' }}>{tr.ticketsPage.offlineNoSavedTitle}</p>
                <p style={{ margin: 0, fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' }}>{tr.ticketsPage.offlineNoSavedBody}</p>
              </div>
            )}
          </div>
        </main>
        </DashboardShell>
      </>
    )
  }

  // Extracted so the four date-sections above can share one card
  // renderer instead of duplicating this JSX per bucket.
  // BUG-2610-001 - `offlineView`: a saved ticket, QR only, no actions
  // (they all need the network) and no tap-through to the event page.
  function renderCard(b: BookingItem, offlineView = false) {
              const eff = effectiveStatus(b)
              const s = STATUS_STYLE[eff] || STATUS_STYLE.PENDING
              const StatusIcon = STATUS_ICON[eff] || ClockIcon
              const isLivePending = eff === 'PENDING'
              const showAttendancePill = eff === 'CONFIRMED' && isPastEvent(b)
              // GEN-2609-068 - v6 redesign: cancelled/refunded cards are
              // ghosted (55% opacity) and non-interactive, matching the
              // v6 mockup exactly - a deliberate decision, not a silent
              // copy. Flagged in docs/design.md/HANDOFF.md as worth
              // Hitesh's explicit confirmation: the event itself already
              // happened or the booking is dead either way, so there's
              // an argument a still-tappable card (to see the past event
              // page / who else went) is more useful than a fully inert
              // one. Kept matching the mockup for this pass since it's
              // the simpler, lower-risk default - easy to reverse if
              // that confirmation comes back the other way.
              const isGhosted = eff === 'CANCELLED' || eff === 'REFUNDED'
              const inert = isGhosted || offlineView
              const typeKey = (b.event.type in tr.eventTypes ? b.event.type : 'OPEN_MIC') as keyof typeof tr.eventTypes
              const typeLabel = tr.eventTypes[typeKey]
              const isNavigating = navigatingId === b.event.id
              // The QR only makes sense once a booking is actually
              // CONFIRMED (matches the existing "Download ticket PDF"
              // button's own gating below) - a PENDING/CANCELLED/
              // REFUNDED booking has nothing to scan at a door.
              // Tickets B (Hitesh, 14 Oct) - nor once the event is past
              // (the page's own isPastEvent rule, offline view included):
              // no QR, no "Scan at door"; Download PDF stays.
              const showQr = eff === 'CONFIRMED' && !isPastEvent(b)
              const used = eff === 'CONFIRMED' && !!b.checkedInAt
              // A free booking reads "Free" rather than hiding the amount.
              // Offline tickets carry no amounts (src/lib/offline-tickets.ts),
              // so their 0 is unknown, not free.
              const showPaid = !offlineView
              return (
                <div
                  key={b.id}
                  data-afa-ticket-card={b.id}
                  role={inert ? undefined : 'link'}
                  tabIndex={inert ? undefined : 0}
                  aria-busy={isNavigating}
                  onClick={inert ? undefined : () => goToEvent(b.event.id)}
                  onKeyDown={
                    inert
                      ? undefined
                      : (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            goToEvent(b.event.id)
                          }
                        }
                  }
                  className={inert ? undefined : 'afa-focusable'}
                  style={{
                    position: 'relative',
                    overflow: 'hidden',
                    background: 'var(--afa-surface-raised)',
                    borderRadius: 'var(--afa-radius-xl)',
                    border: isGhosted ? '1px solid var(--afa-tint-06)' : '1px solid var(--afa-tint-10)',
                    cursor: inert ? 'default' : navigatingId && !isNavigating ? 'default' : 'pointer',
                    opacity: (isGhosted ? 0.55 : 1) * (navigatingId && !isNavigating ? 0.5 : 1) * (used ? 0.85 : 1),
                    transition: 'opacity 0.15s ease',
                  }}
                >
                  {isNavigating && (
                    <div style={{ position: 'absolute', inset: 0, zIndex: 2, background: 'var(--afa-scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <div style={{ width: '26px', height: '26px', borderRadius: '50%', border: '3px solid var(--afa-border-resting)', borderTopColor: 'var(--afa-amber)', animation: 'afa-spin 0.7s linear infinite' }} />
                    </div>
                  )}

                  {/* Hero: 112px (down from 132px), bottom-up gradient,
                      category + title over the image, status chip
                      top-right. EventPoster already builds on Photo.tsx
                      (grayscale+amber-duotone real photos) with an
                      illustrated fallback for a missing/broken
                      posterImage - kept as-is rather than calling
                      Photo.tsx directly and losing that fallback. */}
                  <div style={{ position: 'relative', height: '112px', overflow: 'hidden' }}>
                    <EventPoster posterImage={b.event.posterImage} title={b.event.title} type={b.event.type} typeLabel={typeLabel} hideCaption />
                    <div
                      style={{
                        position: 'absolute', inset: 0,
                        background: 'linear-gradient(180deg, rgba(10,10,10,0) 35%, var(--afa-scrim-strong) 100%)', // token-ok(rgb-rgba-literal): transparent end of an image fade, structural
                      }}
                    />
                    <div style={{ position: 'absolute', right: 10, top: 10 }}>
                      <span style={{ display: 'flex', gap: 'var(--afa-space-6px)', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <Badge
                          variant="status-compact"
                          tone={s}
                          icon={<StatusIcon style={{ width: 11, height: 11 }} />}
                          style={{ whiteSpace: 'normal', textAlign: 'right', maxWidth: '150px' }}
                        >
                          {tr.bookingStatus[eff as keyof typeof tr.bookingStatus] || tr.bookingStatus.PENDING}
                        </Badge>
                        {showAttendancePill && (
                          <Badge variant="status-compact" tone={b.checkedInAt || b.attendance === 'ATTENDED' ? STATUS_TONE.sage : STATUS_TONE.muted} data-afa-attendance={b.checkedInAt || b.attendance === 'ATTENDED' ? 'ATTENDED' : b.attendance === 'NO_SHOW' ? 'NO_SHOW' : 'MISSED'}>
                            {b.checkedInAt || b.attendance === 'ATTENDED' ? tr.ticketsPage.attendedPill : b.attendance === 'NO_SHOW' ? tr.payAtEntry.noShow : tr.ticketsPage.missedPill}
                          </Badge>
                        )}
                      </span>
                    </div>
                    <div style={{ position: 'absolute', left: 14, right: 14, bottom: 10 }}>
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.14em', color: 'var(--afa-amber)' }}>
                        {typeLabel}
                      </div>
                      <h3
                        style={{
                          marginTop: 'var(--afa-space-2px)', fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 700, lineHeight: 1.25, color: 'var(--afa-text-primary)',
                          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        }}
                      >
                        {b.event.title}
                      </h3>
                    </div>
                  </div>

                  {/* Meta row: date/time + venue, font-sans 12px. */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 'var(--afa-space-4)', rowGap: 'var(--afa-space-1)', padding: 'var(--afa-space-10px) var(--afa-space-14px) 0' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-6px)', fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)' }}>
                      <CalendarIcon style={{ width: 12, height: 12, color: 'var(--afa-text-muted)', flexShrink: 0 }} />
                      {formatDate(b.event.date, 'short', locale)} · {b.event.startTime}
                    </span>
                    {b.event.venueLost && (
                      <span data-afa-ticket-venue-change style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-6px)', fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', fontWeight: 600 }}>
                        <PinIcon style={{ width: 12, height: 12, color: 'var(--afa-text-muted)', flexShrink: 0 }} />
                        {tr.eventsPage.venueChangeInProgress}
                      </span>
                    )}
                    {b.event.venue && (
                      <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-6px)', fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <PinIcon style={{ width: 12, height: 12, color: 'var(--afa-text-muted)', flexShrink: 0 }} />
                        {b.event.venue.name}, {b.event.venue.city}
                      </span>
                    )}
                  </div>

                  {/* Ticket stub row (Tier / Qty / Ref) - new shared
                      StubRow component (src/components/ui/StubRow.tsx),
                      inset on --afa-surface-inverse. */}
                  <div style={{ margin: 'var(--afa-space-10px) var(--afa-space-14px) 0' }}>
                    <StubRow cells={stubCells(b, tr)} />
                  </div>

                  <div onClick={(e) => e.stopPropagation()}>
                    {/* CONFIRMED: perforated divider, QR inline with
                        price, 3-button equal-weight outline row. */}
                    {eff === 'CONFIRMED' && (
                      <>
                        <div style={{ padding: 'var(--afa-space-14px) var(--afa-space-14px) 0' }}>
                          <PerfDivider />
                        </div>
                        {(showQr || showPaid) && (
                        <div style={{ display: 'flex', gap: 'var(--afa-space-14px)', padding: 'var(--afa-space-3) var(--afa-space-14px) var(--afa-space-14px)', alignItems: 'flex-start' }}>
                          {showQr && (
                          <div data-afa-ticket-qr style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--afa-space-6px)', flexShrink: 0 }}>
                            {/* B7 item 3 - the white quiet zone is in the image; 104 px keeps it scannable and fits the card at 390. */}
                            <TicketQrButton value={b.id} size={104} copy={qrCopy(tr)} ticket={{ kind: 'buyer', eventTitle: b.event.title, people: bookingPeople(b.seats), ref: b.ticketCode || b.id }} />
                            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--afa-text-muted)', textAlign: 'center' }}>
                              {used ? tr.ticketsPage.scannedLabel : tr.ticketsPage.scanAtDoor}
                            </span>
                          </div>
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            {showPaid && b.paymentMethod === 'AT_ENTRY' && (
                              // D1 - reserved on AFA, paid to the organiser at the venue.
                              <div style={{ marginBottom: 'var(--afa-space-2)' }}>
                                <Badge variant="status-compact" tone={STATUS_TONE.muted} data-afa-pay-at-entry-badge>
                                  {tr.payAtEntry.badge.replace('{amount}', b.totalAmount.toLocaleString('en-IN'))}
                                </Badge>
                                {/* 30 Nov 2026 - the separate "does not collect this payment" line was dropped: the line below says the same. */}
                                <p data-afa-direct-pay-disclosure style={{ margin: 'var(--afa-space-2px) 0 0', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-muted)' }}>{tr.payAtEntry.payAtVenueLine}</p>
                                {/* Batch 3 item 2 - unpaid seats are released 30 min before the start. */}
                                {b.doorRelease && (
                                  <p data-afa-door-release-note style={{ margin: 'var(--afa-space-2px) 0 0', fontSize: 'var(--afa-text-caption)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                                    {(b.doorRelease.late ? tr.payAtEntry.doorReleaseLateNote : tr.payAtEntry.doorReleaseNote).replace('{time}', istClock(new Date(b.doorRelease.at)))}
                                  </p>
                                )}
                                {/* B7 FIX-1 - whoever enters first pays for everyone. */}
                                {!b.entryPaidAt && bookingPeople(b.seats) > 1 && (
                                  <p data-afa-buyer-due-at-door style={{ margin: 'var(--afa-space-2px) 0 0', fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-primary)' }}>
                                    {doorNote(dueAtDoor({ paymentMethod: b.paymentMethod, totalAmount: b.totalAmount, entryPaidAt: b.entryPaidAt }, bookingPeople(b.seats)), tr)}
                                  </p>
                                )}
                              </div>
                            )}
                            {showPaid && b.paymentMethod !== 'AT_ENTRY' && (
                              <div style={{ marginBottom: 'var(--afa-space-2)' }}>
                                {b.totalAmount > 0 && (
                                  <p style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-caption)', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--afa-text-muted)' }}>{tr.ticketsPage.paidLabel}</p>
                                )}
                                <p data-afa-ticket-paid style={{ margin: 'var(--afa-space-2px) 0 0', fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-body-lg)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>
                                  {b.totalAmount > 0 ? `₹${b.totalAmount.toLocaleString('en-IN')}` : tr.eventDetailPage.freeAmount}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                        )}
                        {!offlineView && b.venueChangeRefund && !keptAfterVenueChange.has(b.id) && (
                          <div data-afa-venue-change-offer style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)', padding: '0 var(--afa-space-14px) var(--afa-space-3)' }}>
                            {b.venueChangeRefund.until && (
                              <p data-afa-schedule-change-note style={{ margin: 0, fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.85 }}>
                                {tr.ticketsPage.scheduleChangeNoteTemplate.replace('{time}', formatDate(b.venueChangeRefund.until, 'dateTime', locale))}
                              </p>
                            )}
                            <Button variant="primary" size="sm" onClick={() => keepAfterChange(b)} style={ACTION_STYLE}>
                              {tr.ticketsPage.venueChangeKeep}
                            </Button>
                            <Button
                              variant="outline-neutral"
                              size="sm"
                              onClick={() => venueChangeRefund(b)}
                              disabled={cancelling === b.id}
                              style={{ ...ACTION_STYLE, opacity: cancelling === b.id ? 0.6 : 1 }}
                            >
                              {cancelling === b.id ? tr.ticketsPage.cancellingEllipsis : offerRefundLabel(b.venueChangeRefund)}
                            </Button>
                          </div>
                        )}
                        {!offlineView && (
                        <div data-afa-ticket-actions style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)', padding: '0 var(--afa-space-14px) var(--afa-space-14px)' }}>
                          {/* BUG-2610-012 - the actions used to share the narrow
                              column beside the QR (about 70px each at 390, and the
                              2-up desktop grid is narrower still), so every label
                              wrapped to two lines and spilled past its border. They
                              now stack at the card's full width under the QR, one
                              line each, 44px tall (ACTION_STYLE). */}
                          <Button
                            variant="outline-neutral"
                            size="sm"
                            href={`/api/bookings/${b.id}/ticket`}
                            style={ACTION_STYLE}
                          >
                            <DownloadIcon style={{ width: 13, height: 13 }} />
                            {tr.ticketsPage.downloadPdfShort}
                          </Button>
                          <MessageButton
                            contextType="BOOKING"
                            contextId={b.id}
                            label={tr.ticketsPage.messageOrganiser}
                            icon={<MessageIcon style={{ width: 13, height: 13 }} />}
                            variant="outline-neutral"
                            style={ACTION_STYLE}
                          />
                          {!isPastEvent(b) && !isCheckedIn(b) && !b.usedAtDoor && !b.entryPaidAt && (
                            <Button
                              variant="outline-neutral"
                              size="sm"
                              onClick={() => cancelBooking(b)}
                              disabled={cancelling === b.id || checkingRefund === b.id}
                              title={previewRefund(b, tr).label}
                              style={{ ...ACTION_STYLE, opacity: cancelling === b.id ? 0.6 : 1 }}
                            >
                              {cancelling === b.id ? tr.ticketsPage.cancellingEllipsis : tr.ticketsPage.cancelTicketButton}
                            </Button>
                          )}
                        </div>
                        )}
                      </>
                    )}

                    {/* PENDING: single fill-solid Pay Now + outline
                        Cancel - matches current behavior, restyled. */}
                    {/* GEN-2612-022 - UPI direct: pay page link until
                        "I've paid", then the waiting line (no ticket/QR
                        until the organiser confirms). */}
                    {isLivePending && b.paymentMethod === 'DIRECT' && b.upiPaidMarkedAt && (
                      <p data-testid="ticket-upi-waiting" style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', padding: 'var(--afa-space-3) var(--afa-space-14px) var(--afa-space-14px)' }}>
                        {tr.audienceUpi.waiting.replace('{organiser}', b.event.organiser?.orgName || '')}
                      </p>
                    )}
                    {/* B4 D (23 Dec) - an unpaid reserved ticket says by when to pay. */}
                    {isLivePending && b.totalAmount > 0 && b.expiresAt && !(b.paymentMethod === 'DIRECT' && b.upiPaidMarkedAt) && (
                      <p data-afa-pay-by style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.85, margin: 0, padding: 'var(--afa-space-3) var(--afa-space-14px) 0' }}>
                        {tr.ticketsPage.payByTemplate.replace('{time}', formatDate(b.expiresAt, 'dateTime', locale))}
                      </p>
                    )}
                    {isLivePending && !(b.paymentMethod === 'DIRECT' && b.upiPaidMarkedAt) && (
                      <div style={{ display: 'flex', gap: 'var(--afa-space-2)', padding: 'var(--afa-space-3) var(--afa-space-14px) var(--afa-space-14px)' }}>
                        {b.totalAmount > 0 && b.paymentMethod === 'DIRECT' && (
                          <Button variant="primary" size="sm" href={`/tickets/upi/${b.id}`} style={{ flex: 1 }}>
                            {tr.audienceUpi.payNow}
                          </Button>
                        )}
                        {b.totalAmount > 0 && b.paymentMethod !== 'DIRECT' && (
                          <Button variant="primary" size="sm" href={`/checkout/${b.id}`} style={{ flex: 1 }}>
                            {tr.ticketsPage.payNowArrow}
                          </Button>
                        )}
                        <Button
                          variant="outline-neutral"
                          size="sm"
                          onClick={() => cancelBooking(b)}
                          disabled={cancelling === b.id}
                          style={{ flex: b.totalAmount > 0 ? 1 : undefined, opacity: cancelling === b.id ? 0.6 : 1 }}
                        >
                          {cancelling === b.id ? tr.ticketsPage.cancellingEllipsis : tr.ticketsPage.cancelButton}
                        </Button>
                      </div>
                    )}

                    {/* CANCELLED / REFUNDED: status note only, no
                        actions - card itself is ghosted/non-interactive
                        above. */}
                    {isGhosted && b.cancelledAt && (() => {
                      // R2 fix - refunded / refund pending (owed, retried hourly) / nothing owed.
                      const note = refundNote({
                        bookingStatus: eff === 'REFUNDED' ? 'REFUNDED' : b.status,
                        refundAmountRupees: b.refundAmount,
                        refundStatus: b.refundInfo?.refundStatus ?? null,
                        refundOwedPaise: b.refundInfo?.refundOwedPaise ?? null,
                        refundedPaise: b.refundInfo?.refundedPaise ?? null,
                        totalAmount: b.totalAmount,
                      })
                      return (
                        <p data-afa-refund-note={note.kind} style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: note.kind === 'pending' || note.kind === 'in_progress' ? 0.85 : 0.55, padding: '0 var(--afa-space-14px) var(--afa-space-14px)' }}>
                          {note.kind === 'refunded'
                            ? tr.ticketsPage.refundedNoteTemplate.replace('{amount}', note.amountRupees.toLocaleString('en-IN'))
                            : note.kind === 'pending'
                              ? tr.ticketsPage.refundPendingTemplate.replace('{amount}', note.amountRupees.toLocaleString('en-IN'))
                              : note.kind === 'in_progress'
                                ? tr.ticketsPage.refundInProgressTemplate.replace('{amount}', note.amountRupees.toLocaleString('en-IN'))
                                : note.kind === 'free'
                                  ? tr.ticketsPage.freeTicketCancelled
                                  : tr.ticketsPage.cancelledNoRefund}
                        </p>
                      )
                    })()}

                    {/* B3 B2 - a cancelled/refunded booking no longer says "Going with ... (confirmed)". */}
                    {eff === 'CONFIRMED' && b.companionTags && b.companionTags.length > 0 && (
                      <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.65, margin: 0, padding: isGhosted ? '0 var(--afa-space-14px) var(--afa-space-14px)' : '0 var(--afa-space-14px) var(--afa-space-14px)' }}>
                        {tr.ticketsPage.goingWith}{' '}
                        {b.companionTags.map((t, i) => (
                          <span key={t.id}>
                            {i > 0 && ', '}
                            {t.taggedUser.displayName || t.taggedUser.name}{' '}
                            {t.status === 'PENDING' ? tr.checkoutPage.companionPending : t.status === 'ACCEPTED' ? tr.checkoutPage.companionConfirmed : tr.checkoutPage.companionDeclined}
                          </span>
                        ))}
                      </p>
                    )}

                    {/* BUG-2612-029 - tag friends from My Tickets (pay-at-entry
                        and free bookings never reach checkout, where tagging
                        used to live). Same UI + consent + APIs. */}
                    {!offlineView && (taggingBooking === b.id || showTagFriends({ status: eff, seats: ticketQty(b), tags: b.companionTags ?? [], isPast: isPastEvent(b) })) && (
                      <div data-afa-tag-friends style={{ padding: '0 var(--afa-space-14px) var(--afa-space-14px)' }}>
                        {taggingBooking === b.id ? (
                          <CompanionTagger
                            bookingId={b.id}
                            onTagsChange={(tags) => setBookings((prev) => prev.map((x) => (x.id === b.id ? { ...x, companionTags: tags } : x)))}
                          />
                        ) : (
                          <Button variant="outline-neutral" size="sm" onClick={() => setTaggingBooking(b.id)} data-afa-tag-friends-open style={ACTION_STYLE}>
                            {tr.checkoutPage.tagFriendsCta}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
  }
}
