'use client'

import ArtistBuyInModePicker from '@/components/dashboard/ArtistBuyInModePicker'
import { parseArtistPaymentMode, type ArtistPaymentMode } from '@/lib/artist-payment-mode'
import { publishFlagForEditSave } from '@/lib/edit-save-publish'
import { saveButtonLabel, type SaveAction } from '@/lib/save-action'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, use, useCallback } from 'react'
import Link from 'next/link'
import SiteNav from '@/components/SiteNav'
import BackLink from '@/components/BackLink'
import { useToast } from '@/components/Toast'
import { currentPathForVerify, errorWithVerifyAction } from '@/lib/phone-gate'
import PresetSelectWithOther from '@/components/PresetSelectWithOther'
import BrandLoader from '@/components/BrandLoader'
import SeatLayoutPreview, { PreviewSeat, colorForZone } from '@/components/SeatLayoutPreview'
import Button from '@/components/ui/Button'
import { STATUS_TONE } from '@/lib/statusStyle'
import { EVENT_TERMS_CHECKLIST, SPECIAL_NOTES_MAX_LENGTH, REFUND_POLICY_LINK, AGE_LIMIT_PRESETS } from '@/lib/event-terms'
import { billableHours, hourlyNote, hourlyTotal } from '@/lib/venue-billing'
import { presetLabels, longEventText, seatsText, sectionsText, weekdayName } from '@/components/dashboard/eventFormText'
import { useLocale } from '@/lib/i18n/translate'
import { useConfirm } from '@/components/ConfirmDialog'
import { PageTitle } from '@/components/dashboard/PageTitle'
import { formatINR } from '@/lib/money-display'
import { eventLimitMessage, limitErrorFromResponse, venueSeatCapacity } from '@/lib/event-limits'
import { collectEventEditErrors, editErrorToast, editValidationMode, type EditErrorField, type EditFieldError } from '@/lib/event-edit-validation'
import { EventLimitFieldError } from '@/components/dashboard/EventLimitFieldError'
import { eventSavedPath } from '@/lib/event-save-redirect'
import PaymentModePicker, { usePaidBookingsEnabled } from '@/components/dashboard/PaymentModePicker'
import { useLaunchWaves } from '@/hooks/useLaunchWaves'
import { WAVE_BLOCKED_CONTROL_STYLE, paymentTypeBlocked, venueAmountBlocked, waveErrorMessage } from '@/lib/launch-waves-ui'
import WaveSoonNote from '@/components/WaveSoonNote'
import { type EventPaymentMode, initialPickerMode } from '@/lib/pay-at-entry'
import { Icon, INLINE_ICON_STYLE } from '@/components/Icon'
import { SPECIAL_NOTES_ANCHOR } from '@/lib/event-note-review'
import { guardSignIn } from '@/lib/sign-in-guard'
import { scheduleRefundConfirmText, type ScheduleRefundPre } from '@/lib/schedule-refund-confirm-text'
import TimeAmPmHint from '@/components/TimeAmPmHint'

interface SeatSection {
  id?: string
  name: string
  seats: number
  price: number
  level?: string
}

interface VenueDayRate {
  dayOfWeek: string
  hourlyRate: number | null
  dailyRate: number | null
}

interface VenueOption {
  id: string
  name: string
  city: string
  capacity: number
  seatMap?: { sections?: SeatSection[] } | null
  seatingMode?: 'GENERAL_ADMISSION' | 'NUMBERED'
  seats?: PreviewSeat[]
  zonePrices?: { level: string; zoneName: string; suggestedPrice: number | null }[]
  rateType?: 'HOURLY' | 'DAILY' | 'FLEXIBLE' | null
  hourlyRate?: number | null
  dailyRate?: number | null
  minDurationHours?: number | null
  dayRates?: VenueDayRate[]
}

interface EventDetail {
  id: string
  title: string
  description: string
  type: string
  status: string
  date: string
  startTime: string
  endTime: string
  isFree: boolean
  paymentMode?: string | null
  ticketPrice: number | null
  totalSeats: number
  dresscode?: string | null
  vibe?: string | null
  surpriseAct: boolean
  plusOnesRequired: number
  plusOneAudienceOnly?: boolean
  termsChecklist?: string[]
  specialNotes?: string | null
  ageLimit?: string | null
  specialNotesStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED'
  specialNotesRejectionReason?: string | null
  defaultCompensationType: 'FREE' | 'PAID' | 'BUY_IN'
  defaultFeeAmount: number | null
  defaultBuyInAmount: number | null
  artistPaymentMode?: string | null
  venue: { id: string } | null
  venueBooking: { amount: number; fromDate: string; toDate: string } | null
  // Batch 3 item 1 - 'paid' locks date, start, end and venue.
  venueEditLock?: 'open' | 'accepted_unpaid' | 'paid'
  ticketTiers?: { sectionName: string; level?: string; price: number; totalSeats: number }[]
  isCompetitionShow?: boolean
  competitionPrizeFirst?: string | null
  competitionPrizeSecond?: string | null
  competitionPrizeThird?: string | null
  celebrities?: { id: string; name: string; photoUrl: string | null; status: 'PENDING' | 'ACCEPTED' | 'DECLINED'; userId: string | null }[]
  panelists?: { id: string; name: string; bio: string | null; photoUrl: string | null; status: 'PENDING' | 'ACCEPTED' | 'DECLINED'; userId: string | null }[]
  audienceVoteWeight?: number | null
  panelistVoteWeight?: number | null
  celebrityVoteWeight?: number | null
}

const inputStyle = {
  width: '100%',
  padding: 'var(--afa-space-10px) var(--afa-space-3)',
  borderRadius: 'var(--afa-radius-sm)',
  border: '1px solid var(--afa-border-resting)',
  background: 'var(--afa-surface-raised)',
  fontSize: 'var(--afa-text-body)',
  color: 'var(--afa-text-primary)',
}

const labelStyle = {
  display: 'block',
  fontSize: 'var(--afa-text-ui)',
  fontWeight: 600,
  marginBottom: 'var(--afa-space-6px)',
  color: 'var(--afa-text-primary)',
}

const EVENT_TYPES = ['OPEN_MIC', 'STAND_UP', 'POETRY', 'THEATER', 'LINEUP']
const DRESSCODE_PRESETS = ['Casual', 'Smart Casual', 'Formal', 'Costume / Theme']
const VIBE_PRESETS = ['High Energy', 'Intimate', 'Chill', 'Curated', 'Family-Friendly']

function toDateInputValue(dateStr: string) {
  return new Date(dateStr).toISOString().slice(0, 10)
}

// Past-date calendar fix (31 Jul feedback) - same reasoning as
// create/page.tsx's identical helper: computed in LOCAL time, not UTC, so
// IST users don't get blocked from selecting today's own date during the
// first ~5.5 hours of the local day.
function todayLocalDateString() {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

// Companion to todayLocalDateString (31 Jul follow-up) - see
// create/page.tsx for the identical helper and reasoning.
function nowLocalTimeString() {
  const d = new Date()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

// BUG-2609-045 (button consolidation, phase 1) - byte-identical dismiss
// button, previously duplicated in the Celebrity and Panelist invite
// rows. Local extraction rather than Button.tsx - no existing variant
// matches this opacity (0.5) + fontSize (16px) combination without a
// visible change from `secondary` (0.4 opacity, 13px).
function RemoveRowButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <Button variant="icon" type="button" onClick={onClick} style={{ color: 'var(--afa-text-primary)', opacity: 0.5, fontSize: 'var(--afa-text-title)' }} aria-label={label}>✕</Button>
  )
}

export default function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  // GEN-2610-007 - the form reads organiserDashboard.eventForm (shared with
  // Create Event) and .editEvent; the terms checklist its translated labels.
  const { t: tr, locale } = useLocale()
  const f = tr.organiserDashboard.eventForm
  const ed = tr.organiserDashboard.editEvent
  const d = tr.organiserDashboard.eventDetail
  const labels = presetLabels(f)
  // Invite pills: the label only; the stored status stays English.
  const inviteStatusLabel = (st: string) => (st === 'ACCEPTED' ? ed.inviteAccepted : st === 'DECLINED' ? ed.inviteDeclined : st === 'PENDING' ? ed.invitePending : st)
  const { id } = use(params)
  const { data: session, status } = useSession()
  const router = useRouter()
  const [event, setEvent] = useState<EventDetail | null>(null)
  // Batch 3 item 1 - a paid venue booking locks date, start, end and venue.
  const venuePaidLocked = event?.venueEditLock === 'paid'
  const [venues, setVenues] = useState<VenueOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [saving, setSaving] = useState(false)
  // BUG-2612-037 - which button started the save (labels only).
  const [savingAction, setSavingAction] = useState<SaveAction | null>(null)
  // BUG-2612-020 - a seats/price limit error, shown inline at its field.
  // BUG-2612-042 - every field error at once (was: one toast at a time).
  const [fieldErrors, setFieldErrors] = useState<EditFieldError[]>([])
  const fieldError = (field: EditErrorField) => fieldErrors.find((e) => e.field === field)?.message ?? null

  const [formData, setFormData] = useState({
    title: '', description: '', type: 'OPEN_MIC', date: '', startTime: '', endTime: '',
    totalSeats: '', dresscode: '', vibe: '',
  })
  // D1b - Free / Pay at entry / Online payment. Loaded from the event's
  // stored paymentMode (an ONLINE event stays ONLINE while the switch is
  // off - never silently converted); isFree is derived from it.
  const [paymentMode, setPaymentMode] = useState<EventPaymentMode>('FREE')
  const isFree = paymentMode === 'FREE'
  const paidBookingsEnabled = usePaidBookingsEnabled()
  const [ticketPrice, setTicketPrice] = useState('')
  const [surpriseAct, setSurpriseAct] = useState(false)
  // FEAT-2608-045 - specialNotesOriginal tracks what was loaded from the
  // server so the "you're about to reset this to pending" warning only
  // shows when the organiser has actually typed something different, not
  // on every render just because the field has a value.
  const [termsChecklist, setTermsChecklist] = useState<string[]>([])
  const [specialNotes, setSpecialNotes] = useState('')
  const [ageLimit, setAgeLimit] = useState('')
  const [specialNotesOriginal, setSpecialNotesOriginal] = useState('')
  const [specialNotesStatus, setSpecialNotesStatus] = useState<'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED'>('NONE')
  const [specialNotesRejectionReason, setSpecialNotesRejectionReason] = useState<string | null>(null)
  const [isCompetitionShow, setIsCompetitionShow] = useState(false)
  const [competitionPrizeFirst, setCompetitionPrizeFirst] = useState('')
  const [competitionPrizeSecond, setCompetitionPrizeSecond] = useState('')
  const [competitionPrizeThird, setCompetitionPrizeThird] = useState('')
  // Accept-to-Appear (§8, session 57) - panelists/celebrities are no
  // longer free-text/full-replace state; they're server-owned rows fetched
  // straight from `event`, with their own dedicated invite/remove
  // endpoints. Only the search-and-invite UI needs local state.
  const [panelistSearch, setPanelistSearch] = useState('')
  const [panelistSearchResults, setPanelistSearchResults] = useState<{ id: string; name: string; displayName: string | null; avatar: string | null }[]>([])
  const [panelistBioDraft, setPanelistBioDraft] = useState('')
  const [panelistInviting, setPanelistInviting] = useState(false)
  const [celebritySearch, setCelebritySearch] = useState('')
  const [celebritySearchResults, setCelebritySearchResults] = useState<{ id: string; name: string; displayName: string | null; avatar: string | null }[]>([])
  const [celebrityInviting, setCelebrityInviting] = useState(false)

  // Audience Choice voting weight override (§6, session 58) - blank
  // means "follow the platform default", same nullable-resolve pattern
  // as PlatformSettings.artistRosterHypeScoreLookback elsewhere in this
  // epic.
  const [audienceVoteWeight, setAudienceVoteWeight] = useState('')
  const [panelistVoteWeight, setPanelistVoteWeight] = useState('')
  const [celebrityVoteWeight, setCelebrityVoteWeight] = useState('')
  const [voteWeightSaving, setVoteWeightSaving] = useState(false)
  const [plusOnesRequired, setPlusOnesRequired] = useState('0')
  // BUG-2612-017 rule 3 - organiser's "audience only" +1 switch.
  const [plusOneAudienceOnly, setPlusOneAudienceOnly] = useState(false)
  // 30 Nov 2026 - a +1 is a supporter's reservation, so it can't happen while W3 (tickets) is closed.
  const ticketsOpenForPlusOnes = useLaunchWaves().W3
  const [defaultCompensationType, setDefaultCompensationType] = useState<'FREE' | 'PAID' | 'BUY_IN'>('FREE')
  // S1b-b2 - launch wave W4 (paid B2B) closed: attaching a venue with an
  // amount > 0 is blocked, and PAID / BUY_IN can't be newly picked (an
  // event already saved that way keeps its value). Admin bypasses.
  const directOpen = useLaunchWaves().W2 // paid direct bookings follow W2 (W4 retired 30 Nov)
  const [defaultFeeAmount, setDefaultFeeAmount] = useState('')
  const [defaultBuyInAmount, setDefaultBuyInAmount] = useState('')
  // B5 - how artists pay the buy-in. An older Buy-in event keeps null (as
  // today) until the organiser picks; switching to Buy-in here picks the default.
  const [artistPaymentMode, setArtistPaymentMode] = useState<ArtistPaymentMode | null>(null)
  const [loadedCompType, setLoadedCompType] = useState<string | null>(null)
  const [venueId, setVenueId] = useState('')
  const [bookingAmount, setBookingAmount] = useState('')


  // §9.2 (26 Jul) - Edit Event was on an older/diverged pricing form that
  // never derived per-zone pricing for Numbered venues at all (only a
  // flat ticketPrice field existed here) - same derivation as the Create
  // page below, so Numbered-venue events can actually be repriced after
  // creation instead of silently falling back to a field that doesn't
  // apply to them.
  const [tierPrices, setTierPrices] = useState<Record<string, string>>({})
  const tierKey = (s: { name: string; level?: string }) => `${s.level || ''}::${s.name}`
  // Existing per-section prices already saved on this event, keyed by
  // `${level}::${sectionName}` (level-aware, 28 Jul - was sectionName
  // alone) - takes priority over the venue's own suggested default
  // when first populating tierPrices, since re-opening Edit shouldn't
  // silently reset an organiser's already-set prices back to the venue
  // owner's mere starting suggestion.
  const [existingTierPrices, setExistingTierPrices] = useState<Record<string, string>>({})
  const originalVenueId = event?.venue?.id || ''
  const venueAmountBlockedByWave = !!venueId && venueId !== originalVenueId && venueAmountBlocked(bookingAmount, directOpen)

  const selectedVenue = venues.find((v) => v.id === venueId)
  // Editing the flagged field (or the venue) clears its inline error.
  useEffect(() => {
    setFieldErrors([])
  }, [formData.totalSeats, ticketPrice, tierPrices, venueId, isFree, defaultFeeAmount, defaultBuyInAmount, defaultCompensationType, bookingAmount])
  // Level-aware (28 Jul): grouped by (level, zoneName) so a same-named
  // zone on two different levels prices independently instead of merging.
  const numberedZoneSections: SeatSection[] =
    selectedVenue?.seatingMode === 'NUMBERED'
      ? Object.entries(
          (selectedVenue.seats || []).reduce<Record<string, number>>((acc, s) => {
            const key = `${s.level || ''}::${s.tierLabel}`
            acc[key] = (acc[key] || 0) + 1
            return acc
          }, {})
        ).map(([key, seatCount]) => {
          const sepIdx = key.indexOf('::')
          const level = key.slice(0, sepIdx)
          const zoneName = key.slice(sepIdx + 2)
          return {
            name: zoneName,
            level,
            seats: seatCount,
            price: selectedVenue.zonePrices?.find((z) => z.zoneName === zoneName && (z.level || '') === level)?.suggestedPrice || 0,
          }
        })
      : []
  const venueSections =
    selectedVenue?.seatingMode === 'NUMBERED'
      ? numberedZoneSections
      : selectedVenue?.seatMap?.sections?.filter((s) => s.name && s.seats) || []
  const usingTierPricing = venueSections.length > 0
  const venueLevels = Array.from(new Set(venueSections.map((s) => s.level || '')))

  const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
  const eventDayOfWeek = formData.date ? DAY_NAMES[new Date(formData.date + 'T00:00:00').getDay()] : null
  const dayOverride = selectedVenue?.dayRates?.find((d) => d.dayOfWeek === eventDayOfWeek)

  // BUG-2609-083 - length and billed hours come from one shared helper
  // (src/lib/venue-billing.ts), the same one the server records with.
  const eventLength = billableHours(formData.startTime, formData.endTime)
  const timeWarning = eventLength ? longEventText(f, eventLength) : null

  let suggestedAmount: number | null = null
  let suggestedAmountNote = ''
  if (selectedVenue?.rateType === 'HOURLY') {
    const rate = dayOverride?.hourlyRate || selectedVenue.hourlyRate
    if (rate && eventLength) {
      const hire = billableHours(formData.startTime, formData.endTime, selectedVenue.minDurationHours) ?? eventLength
      suggestedAmount = hourlyTotal(rate, hire.billedHours)
      // TODO i18n: hourlyNote's "₹/hr × n hr (…, billed as n hr)" formula stays English (venue-billing.ts, shared and unit-tested).
      suggestedAmountNote = `${hourlyNote(rate, hire, selectedVenue.minDurationHours)}${dayOverride?.hourlyRate ? ` — ${f.dayRateSuffix.replace('{day}', weekdayName(locale, formData.date))}` : ''}`
    }
  } else if (selectedVenue?.rateType === 'DAILY') {
    const rate = dayOverride?.dailyRate || selectedVenue.dailyRate
    if (rate) {
      suggestedAmount = rate
      suggestedAmountNote = `${f.dayRate}${dayOverride?.dailyRate ? ` — ${weekdayName(locale, formData.date)}` : ''}`
    }
  }

  // Unlike Create (nothing to preserve), Edit must not silently overwrite
  // an already-negotiated Offer Amount just because the suggested-rate
  // calculation re-runs (e.g. the organiser tweaks the event time). Only
  // auto-fills when the venue itself is being changed away from what was
  // originally attached - a genuinely new pick has no saved amount yet,
  // same as Create's fresh-pick behavior.
  // BUG-2612-023 - the rejected-note push/banner links to #special-notes;
  // the form renders after the fetch, so the browser's own hash jump has
  // nothing to land on. Scroll once the form is there.
  useEffect(() => {
    if (loading || typeof window === 'undefined') return
    if (window.location.hash !== `#${SPECIAL_NOTES_ANCHOR}`) return
    document.getElementById(SPECIAL_NOTES_ANCHOR)?.scrollIntoView({ block: 'start' })
  }, [loading])

  useEffect(() => {
    if (venueId && venueId !== originalVenueId && suggestedAmount !== null) {
      setBookingAmount(String(suggestedAmount))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestedAmount, venueId, originalVenueId])

  useEffect(() => {
    if (venueSections.length > 0) {
      const initial: Record<string, string> = {}
      venueSections.forEach((s) => {
        initial[tierKey(s)] = existingTierPrices[tierKey(s)] ?? (s.price ? String(s.price) : '')
      })
      setTierPrices(initial)
    } else {
      setTierPrices({})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venueId, venues.length])

  useEffect(() => {
    if (status === 'unauthenticated') {
      guardSignIn(router)
    }
  }, [status, router])

  const sessionUserId = (session?.user as { id?: string } | undefined)?.id ?? (session?.user ? 'signed-in' : null)
  useEffect(() => {
    const fetchData = async () => {
      try {
        const [eventRes, venuesRes] = await Promise.all([
          fetch(`/api/events/${id}/owner`),
          fetch('/api/venues'),
        ])
        if (!eventRes.ok) {
          if (eventRes.status === 403) throw new Error(d.noAccess)
          throw new Error(d.notFound)
        }
        const data: EventDetail = await eventRes.json()
        setEvent(data)
        setAudienceVoteWeight(data.audienceVoteWeight != null ? String(data.audienceVoteWeight) : '')
        setPanelistVoteWeight(data.panelistVoteWeight != null ? String(data.panelistVoteWeight) : '')
        setCelebrityVoteWeight(data.celebrityVoteWeight != null ? String(data.celebrityVoteWeight) : '')
        setFormData({
          title: data.title,
          description: data.description,
          type: data.type,
          date: toDateInputValue(data.date),
          startTime: data.startTime,
          endTime: data.endTime,
          totalSeats: String(data.totalSeats),
          dresscode: data.dresscode || '',
          vibe: data.vibe || '',
        })
        // The D1 migration backfilled every event's mode, so the switch
        // fallback (false = Pay at entry, the safe side) is only for odd rows.
        setPaymentMode(initialPickerMode(data, false))
        setTicketPrice(data.ticketPrice != null ? String(data.ticketPrice) : '')
        setSurpriseAct(data.surpriseAct)
        setTermsChecklist(data.termsChecklist || [])
        setSpecialNotes(data.specialNotes || '')
        setAgeLimit(data.ageLimit || '')
        setSpecialNotesOriginal(data.specialNotes || '')
        setSpecialNotesStatus(data.specialNotesStatus || 'NONE')
        setSpecialNotesRejectionReason(data.specialNotesRejectionReason || null)
        setIsCompetitionShow(Boolean(data.isCompetitionShow))
        setCompetitionPrizeFirst(data.competitionPrizeFirst || '')
        setCompetitionPrizeSecond(data.competitionPrizeSecond || '')
        setCompetitionPrizeThird(data.competitionPrizeThird || '')
        setPlusOnesRequired(String(data.plusOnesRequired ?? 0))
        setPlusOneAudienceOnly(data.plusOneAudienceOnly === true)
        setDefaultCompensationType(data.defaultCompensationType || 'FREE')
        setDefaultFeeAmount(data.defaultFeeAmount != null ? String(data.defaultFeeAmount) : '')
        setDefaultBuyInAmount(data.defaultBuyInAmount != null ? String(data.defaultBuyInAmount) : '')
        setArtistPaymentMode(parseArtistPaymentMode(data.artistPaymentMode))
        setLoadedCompType(data.defaultCompensationType || 'FREE')
        setVenueId(data.venue?.id || '')
        setBookingAmount(data.venueBooking?.amount != null ? String(data.venueBooking.amount) : '')
        const existingMap: Record<string, string> = {}
        for (const t of data.ticketTiers || []) {
          existingMap[`${t.level || ''}::${t.sectionName}`] = String(t.price)
        }
        setExistingTierPrices(existingMap)

        if (venuesRes.ok) {
          setVenues(await venuesRes.json())
        }
      } catch (err: any) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    // B6 item 2 - keyed on the user id, not the session object: next-auth
    // hands back a new session object on every window refocus, and reloading
    // here put every unsaved edit (e.g. +1s per artist 1 -> 0) back to the
    // saved value after a save error sent the organiser away and back.
    if (sessionUserId) {
      fetchData()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionUserId, id])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  // Same clamp-on-change discipline as the create page's equivalent field -
  // client-side is decorative, PATCH /api/events/[id] validates independently.
  const handlePlusOnesRequiredChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = e.target
    if (value === '') {
      setPlusOnesRequired('')
      return
    }
    const num = Number(value)
    if (!Number.isFinite(num)) return
    setPlusOnesRequired(String(Math.max(0, Math.min(num, 20))))
  }

  // BUG-2612-042 - scroll to and focus the first invalid field (after the error renders).
  const focusFirstError = (field: EditErrorField) => {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-afa-edit-field="${field}"]`)
      if (!el) return
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      el.focus({ preventScroll: true })
    })
  }

  const save = async (publishOverride?: boolean) => {
    const publishing = publishOverride !== undefined ? publishOverride : event?.status !== 'DRAFT'
    const totalSeatsValue = usingTierPricing
      ? String(venueSections.reduce((sum, s) => sum + (Number(s.seats) || 0), 0))
      : formData.totalSeats
    const ticketTiers = usingTierPricing && !isFree
      ? venueSections.map((s) => ({
          sectionName: s.name,
          level: s.level || '',
          price: Number(tierPrices[tierKey(s)]),
          totalSeats: Number(s.seats),
        }))
      : usingTierPricing
        // Free entry on a tiered venue still needs `ticketTiers` sent (even
        // at ₹0) so PATCH's full-replace persists the current section/seat
        // breakdown rather than leaving stale priced tiers from a previous
        // Paid save in place.
        ? venueSections.map((s) => ({ sectionName: s.name, level: s.level || '', price: 0, totalSeats: Number(s.seats) }))
        : []
    // BUG-2612-042 - all errors at once, inline under each field, copy that
    // fits the state (a live event's edit never says "before publishing"),
    // focus + scroll to the first one, one toast at most.
    const mode = editValidationMode(event?.status, publishing)
    const errors = collectEventEditErrors({
      mode,
      requireAmounts: publishing,
      venueId,
      bookingAmount,
      venueAmountBlockedByWave,
      defaultCompensationType,
      defaultFeeAmount,
      defaultBuyInAmount,
      usingTierPricing,
      isFree,
      tierPricesMissing: venueSections.some((s) => !tierPrices[tierKey(s)] || Number(tierPrices[tierKey(s)]) <= 0),
      totalSeats: totalSeatsValue,
      venueCapacity: selectedVenue ? venueSeatCapacity({ ...selectedVenue, numberedSeatCount: selectedVenue.seats?.length ?? null }) : null,
      ticketPrice: usingTierPricing ? null : ticketPrice,
      tierPrices: ticketTiers.map((t) => t.price),
    }, { ...f, paidVenueSoonNote: tr.launchWaves.paidVenueSoonNote }, formatINR)
    if (errors.length > 0) {
      setFieldErrors(errors)
      const toast = editErrorToast(errors, mode, ed.fixToSave)
      if (toast) showToast(toast, 'error')
      focusFirstError(errors[0].field)
      return
    }
    setSaving(true)

    try {
      const payload = {
          ...formData,
          totalSeats: totalSeatsValue,
          isFree,
          paymentMode,
          ticketPrice: isFree || usingTierPricing ? null : ticketPrice,
          ticketTiers,
          surpriseAct,
          plusOnesRequired: plusOnesRequired ? Number(plusOnesRequired) : 0,
          // No +1s required -> the switch is hidden and has no effect.
          plusOneAudienceOnly: Number(plusOnesRequired) > 0 ? plusOneAudienceOnly : false,
          defaultCompensationType,
          defaultFeeAmount: defaultCompensationType === 'PAID' ? defaultFeeAmount : null,
          defaultBuyInAmount: defaultCompensationType === 'BUY_IN' ? defaultBuyInAmount : null,
          ...(defaultCompensationType !== 'BUY_IN' ? { artistPaymentMode: null } : artistPaymentMode ? { artistPaymentMode } : {}),
          isCompetitionShow,
          competitionPrizeFirst: isCompetitionShow ? competitionPrizeFirst : null,
          competitionPrizeSecond: isCompetitionShow ? competitionPrizeSecond : null,
          competitionPrizeThird: isCompetitionShow ? competitionPrizeThird : null,
          termsChecklist,
          specialNotes: specialNotes.trim() || null,
          ageLimit: ageLimit || null,
          ...(publishOverride !== undefined ? { publish: publishOverride } : {}),
      }
      // Batch 2 (24 Dec) - order: event PATCH first, then the venue request.
      // The PATCH is told about the new venue (nextVenueId) so ONE confirm
      // covers a date/time AND city change, and a "no" there saves nothing.
      // The venue request then carries that confirm and sends the one push.
      const venueChanging = Boolean(venueId && (!event?.venue || event.venue.id !== venueId))
      const send = (extra: Record<string, unknown> = {}) => fetch(`/api/events/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, ...(venueChanging ? { nextVenueId: venueId } : {}), ...extra }),
      })
      // Batch 4 C2 item 2 - tickets AND artists, no Razorpay line when nothing online comes back.
      const askScheduleRefund = (pre: ScheduleRefundPre) => confirm({
        title: ed.scheduleRefundConfirmTitle,
        body: scheduleRefundConfirmText(ed, pre, formatINR),
        confirmLabel: ed.scheduleRefundConfirmCta,
      })
      let refundConfirmed = false
      let res = await send()
      // B4 part 2 (23 Dec) - a date/time move that offers holders a full
      // refund is saved only after the organiser confirms it.
      if (res.status === 409) {
        const pre = await res.clone().json().catch(() => ({}))
        if (pre?.code === 'VENUE_REAPPROVAL_CONFIRM') {
          // Batch 3 item 1 - venue accepted, not paid: ONE popup says both
          // things (re-approval, and the holders' refund offer if any); a
          // "no" saves nothing.
          const offer = pre.scheduleRefund as ScheduleRefundPre | null
          const ok = await confirm({
            title: ed.venueReapprovalTitle,
            body: offer
              ? `${ed.venueReapprovalBody} ${scheduleRefundConfirmText(ed, offer, formatINR)}`
              : ed.venueReapprovalBody,
            confirmLabel: ed.venueReapprovalCta,
          })
          if (!ok) return
          if (offer) refundConfirmed = true
          res = await send({ confirmVenueReapproval: true, ...(offer ? { confirmScheduleRefund: true } : {}) })
        } else if (pre?.code === 'SCHEDULE_REFUND_CONFIRM') {
          const ok = await askScheduleRefund(pre)
          if (!ok) return
          refundConfirmed = true
          res = await send({ confirmScheduleRefund: true })
        }
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        // Batch 4 C item 2 - people have booked: the start can't move earlier.
        if (data?.code === 'EARLIER_START_BLOCKED') throw new Error(ed.earlierStartBlocked)
        const serverLimit = limitErrorFromResponse(data)
        if (serverLimit) {
          const message = eventLimitMessage(serverLimit, f, formatINR)
          setFieldErrors([{ field: serverLimit.field, message }])
          focusFirstError(serverLimit.field)
          throw new Error(message)
        }
        // BUG-2612-018 - a phone-gate 403 gets a "Verify now" action.
        throw errorWithVerifyAction(waveErrorMessage(data, tr.launchWaves, ed.updateFailed), data, tr.addPhone.verifyNowAction, currentPathForVerify())
      }

      // Venue booking is a separate resource, so it's updated as its own request.
      if (venueChanging) {
        const sendVenue = (confirmScheduleRefund: boolean) => fetch('/api/venue-bookings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            venueId,
            eventId: id,
            fromDate: formData.date,
            toDate: formData.date,
            amount: bookingAmount,
            ...(confirmScheduleRefund ? { confirmScheduleRefund: true } : {}),
          }),
        })
        let vbRes = await sendVenue(refundConfirmed)
        if (vbRes.status === 409) {
          // Only if someone booked between the two requests: ask again.
          const pre = await vbRes.clone().json().catch(() => ({}))
          if (pre?.code === 'SCHEDULE_REFUND_CONFIRM') {
            if (!(await askScheduleRefund(pre))) {
              // The event details are already saved: say so, never "Event saved."
              showToast(ed.venueNotChanged, 'error')
              return
            }
            vbRes = await sendVenue(true)
          }
        }
        if (!vbRes.ok) {
          const vbData = await vbRes.json().catch(() => ({}))
          if (vbData.reason === 'PHONE_NOT_VERIFIED') {
            router.push(`/verify-phone?next=${encodeURIComponent(`/dashboard/organiser/events/${id}/edit`)}`)
            return
          }
          throw new Error(`${ed.venueNotChanged} ${waveErrorMessage(vbData, tr.launchWaves, ed.bookVenueFailed)}`)
        }
      }

      showToast(ed.eventSaved, 'success')
      // BUG-2612-022 - stay on this event's organiser page, never "/".
      router.push(eventSavedPath(id))
    } catch (err: any) {
      showToast(err.message || ed.saveEventFailed, 'error', err.toastAction)
    } finally {
      setSaving(false)
    }
  }

  // Accept-to-Appear (§8, session 57) - replaces the old free-text
  // celebrity/panelist photo-upload handlers entirely. Public display
  // always reads the linked account's own avatar once ACCEPTED, so
  // organiser-side photo upload has no path to ever surface publicly
  // anymore; not worth keeping around. refetchEvent() re-pulls the full
  // owner payload after any invite/remove action, same pattern the rest
  // of this page already uses for server-owned state.
  const refetchEvent = useCallback(async () => {
    const res = await fetch(`/api/events/${id}/owner`)
    if (res.ok) setEvent(await res.json())
  }, [id])

  const saveVoteWeights = async (useDefault: boolean) => {
    setVoteWeightSaving(true)
    try {
      const payload = useDefault
        ? { audienceVoteWeight: null, panelistVoteWeight: null, celebrityVoteWeight: null }
        : {
            audienceVoteWeight: Number(audienceVoteWeight),
            panelistVoteWeight: Number(panelistVoteWeight),
            celebrityVoteWeight: Number(celebrityVoteWeight),
          }
      const res = await fetch(`/api/events/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || ed.saveFailed)
      if (useDefault) {
        setAudienceVoteWeight('')
        setPanelistVoteWeight('')
        setCelebrityVoteWeight('')
      }
      showToast(ed.saved, 'success')
      await refetchEvent()
    } catch (err: any) {
      showToast(err.message || ed.saveFailed, 'error')
    } finally {
      setVoteWeightSaving(false)
    }
  }

  const searchPanelistCandidates = async (q: string) => {
    setPanelistSearch(q)
    if (q.trim().length < 2) {
      setPanelistSearchResults([])
      return
    }
    const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}`)
    if (res.ok) {
      const data = await res.json()
      setPanelistSearchResults(data.users)
    }
  }

  const invitePanelist = async (userId: string) => {
    setPanelistInviting(true)
    try {
      const res = await fetch(`/api/events/${id}/panelists/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, bio: panelistBioDraft }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || ed.inviteFailed)
      setPanelistSearch('')
      setPanelistSearchResults([])
      setPanelistBioDraft('')
      showToast(ed.inviteSent, 'success')
      await refetchEvent()
    } catch (err: any) {
      showToast(err.message || ed.inviteFailed, 'error')
    } finally {
      setPanelistInviting(false)
    }
  }

  const removePanelist = async (panelistId: string) => {
    if (!(await confirm({ title: ed.removePanelistTitle, confirmLabel: ed.remove, destructive: true }))) return
    try {
      const res = await fetch(`/api/events/${id}/panelists/${panelistId}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(ed.removeFailed)
      await refetchEvent()
    } catch (err: any) {
      showToast(err.message || ed.removeFailed, 'error')
    }
  }

  const searchCelebrityCandidates = async (q: string) => {
    setCelebritySearch(q)
    if (q.trim().length < 2) {
      setCelebritySearchResults([])
      return
    }
    const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}`)
    if (res.ok) {
      const data = await res.json()
      setCelebritySearchResults(data.users)
    }
  }

  const inviteCelebrity = async (userId: string) => {
    setCelebrityInviting(true)
    try {
      const res = await fetch(`/api/events/${id}/celebrities/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || ed.inviteFailed)
      setCelebritySearch('')
      setCelebritySearchResults([])
      showToast(ed.inviteSent, 'success')
      await refetchEvent()
    } catch (err: any) {
      showToast(err.message || ed.inviteFailed, 'error')
    } finally {
      setCelebrityInviting(false)
    }
  }

  const removeCelebrity = async (celebrityId: string) => {
    if (!(await confirm({ title: ed.removeCelebrityTitle, confirmLabel: ed.remove, destructive: true }))) return
    try {
      const res = await fetch(`/api/events/${id}/celebrities/${celebrityId}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(ed.removeFailed)
      await refetchEvent()
    } catch (err: any) {
      showToast(err.message || ed.removeFailed, 'error')
    }
  }

  if (status === 'loading' || loading) return (<><SiteNav /><BrandLoader label={tr.dashboardChrome.loading} /></>)
  if (!session) return <SiteNav />
  if (error && !event) return (<><SiteNav /><div style={{ padding: 'var(--afa-space-32px)', color: 'var(--afa-error-bright)' }}>{error}</div></>)
  if (!event) return (<><SiteNav /><div style={{ padding: 'var(--afa-space-32px)' }}>{d.notFound}</div></>)

  return (
    <>
      <SiteNav />
      <main style={{ minHeight: '100vh', background: 'var(--afa-surface-raised)', fontFamily: 'var(--font-sans)' }}>
        <div style={{ maxWidth: '760px', margin: '0 auto', padding: 'var(--afa-space-48px) var(--afa-space-6)' }}>
          <BackLink href={`/dashboard/organiser/events/${id}`} label={ed.backToEvent} />

          <PageTitle size="lg" style={{ marginTop: 'var(--afa-space-4)', marginBottom: 'var(--afa-space-2)' }}>
            {ed.title}
          </PageTitle>
          <p style={{ fontSize: 'var(--afa-text-body-lg)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-32px)' }}>
            {ed.subtitle}
          </p>

          <form onSubmit={(e) => e.preventDefault()}>
            <section style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-2)' }}>
                {f.eventDetails}
              </h2>
              <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-5)' }}>
                {f.liveOnlyNote}
              </p>

              <div style={{ marginBottom: 'var(--afa-space-18px)' }}>
                <label style={labelStyle}>{f.titleLabel}</label>
                <input type="text" name="title" value={formData.title} onChange={handleChange} style={inputStyle} required />
              </div>

              <div style={{ marginBottom: 'var(--afa-space-18px)' }}>
                <label style={labelStyle}>{f.descriptionLabel}</label>
                <textarea name="description" value={formData.description} onChange={handleChange} rows={3} style={{ ...inputStyle, resize: 'vertical' as const }} required />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--afa-space-18px)', marginBottom: 'var(--afa-space-18px)' }}>
                <div>
                  <label style={labelStyle}>{f.eventTypeLabel}</label>
                  <select name="type" value={formData.type} onChange={handleChange} style={inputStyle}>
                    {EVENT_TYPES.map((t) => (
                      <option key={t} value={t}>{tr.eventTypes[t as keyof typeof tr.eventTypes] ?? t.replace('_', ' ')}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>{f.dateLabel}</label>
                  <input type="date" name="date" value={formData.date} onChange={handleChange} min={todayLocalDateString()} style={inputStyle} required disabled={venuePaidLocked} />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--afa-space-18px)', marginBottom: 'var(--afa-space-18px)' }}>
                <div>
                  <label style={labelStyle}>{f.startTimeLabel}</label>
                  <input
                    type="time"
                    name="startTime"
                    value={formData.startTime}
                    onChange={handleChange}
                    min={formData.date === todayLocalDateString() ? nowLocalTimeString() : undefined}
                    style={inputStyle}
                    required
                    disabled={venuePaidLocked}
                  />
                  <TimeAmPmHint value={formData.startTime} />
                </div>
                <div>
                  <label style={labelStyle}>{f.endTimeLabel}</label>
                  <input type="time" name="endTime" value={formData.endTime} onChange={handleChange} style={inputStyle} required disabled={venuePaidLocked} />
                  <TimeAmPmHint value={formData.endTime} />
                </div>
              </div>
              {/* Batch 3 item 1 - a paid venue locks date, times and venue (the server answers 409 too). */}
              {venuePaidLocked && (
                <p role="note" data-afa-venue-paid-locked style={{ margin: '0 0 var(--afa-space-18px)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', lineHeight: 1.5 }}>
                  {ed.venuePaidLocked}
                </p>
              )}
              {timeWarning && (
                <p role="status" data-afa-time-warning style={{ margin: '0 0 var(--afa-space-18px)', padding: 'var(--afa-space-10px) var(--afa-space-14px)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-amber-border)', background: 'var(--afa-amber-wash)', color: 'var(--afa-text-primary)', fontSize: 'var(--afa-text-ui)', lineHeight: 1.5 }}>
                  {timeWarning}
                </p>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--afa-space-18px)' }}>
                <div>
                  <label style={labelStyle}>{f.dressCode}</label>
                  <PresetSelectWithOther
                    value={formData.dresscode}
                    onChange={(val) => setFormData((prev) => ({ ...prev, dresscode: val }))}
                    presets={DRESSCODE_PRESETS}
                    placeholder={f.dressCodePlaceholder}
                    presetLabels={labels}
                    noneLabel={f.presetNone}
                    otherLabel={f.presetOther}
                    inputStyle={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>{f.vibe}</label>
                  <PresetSelectWithOther
                    value={formData.vibe}
                    onChange={(val) => setFormData((prev) => ({ ...prev, vibe: val }))}
                    presets={VIBE_PRESETS}
                    placeholder={f.vibePlaceholder}
                    presetLabels={labels}
                    noneLabel={f.presetNone}
                    otherLabel={f.presetOther}
                    inputStyle={inputStyle}
                  />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-2)', marginTop: 'var(--afa-space-18px)', fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>
                <input type="checkbox" checked={surpriseAct} onChange={(e) => setSurpriseAct(e.target.checked)} />
                {f.surpriseAct}
              </label>

              {/* FEAT-2608-045 */}
              <div style={{ marginTop: 'var(--afa-space-6)', paddingTop: 'var(--afa-space-5)', borderTop: '1px solid var(--afa-tint-08)' }}>
                <label style={labelStyle}>{f.eventTerms}</label>
                <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-10px)' }}>
                  {f.eventTermsIntro.split('{link}')[0]}<Link href={REFUND_POLICY_LINK} target="_blank" style={{ color: 'var(--afa-fill-solid)', fontWeight: 600 }}>{f.refundPolicyLink}</Link>{f.eventTermsIntro.split('{link}')[1]}
                </p>

                <div style={{ marginBottom: 'var(--afa-space-4)', maxWidth: '260px' }}>
                  <label style={labelStyle}>{f.ageLimit}</label>
                  <PresetSelectWithOther
                    value={ageLimit}
                    onChange={setAgeLimit}
                    presets={AGE_LIMIT_PRESETS}
                    placeholder={f.ageLimitPlaceholder}
                    presetLabels={labels}
                    noneLabel={f.presetNone}
                    otherLabel={f.presetOther}
                    inputStyle={inputStyle}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--afa-space-2) var(--afa-space-4)' }}>
                  {EVENT_TERMS_CHECKLIST.map((term) => (
                    <label key={term.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--afa-space-2)', fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>
                      <input
                        type="checkbox"
                        checked={termsChecklist.includes(term.key)}
                        onChange={(e) => {
                          setTermsChecklist((prev) =>
                            e.target.checked ? [...prev, term.key] : prev.filter((k) => k !== term.key)
                          )
                        }}
                        style={{ marginTop: '3px' }} // token-ok(spacing-literal): 3px odd value, no exact token (GEN-2609-107)
                      />
                      <span>{tr.eventTermsChecklist[term.key as keyof typeof tr.eventTermsChecklist] || term.label}</span>
                    </label>
                  ))}
                </div>

                <div id={SPECIAL_NOTES_ANCHOR} style={{ marginTop: 'var(--afa-space-18px)', scrollMarginTop: 'var(--afa-space-80px)' }}>
                  <label style={labelStyle}>{f.specialNotes}</label>
                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.55, marginBottom: 'var(--afa-space-6px)' }}>
                    {ed.specialNotesHint}
                  </p>

                  {specialNotesStatus !== 'NONE' && (
                    <div
                      data-afa-special-notes-status={specialNotesStatus}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 'var(--afa-space-6px)',
                        fontSize: 'var(--afa-text-small)',
                        fontWeight: 700,
                        padding: 'var(--afa-space-1) var(--afa-space-10px)',
                        borderRadius: 'var(--afa-radius-pill)',
                        marginBottom: 'var(--afa-space-2)',
                        // BUG-2609-050 - from STATUS_TONE, not re-typed: the
                        // copy used --afa-sage / --afa-error text on the tint,
                        // which fails contrast; the shared tone uses -bright.
                        background: (specialNotesStatus === 'APPROVED' ? STATUS_TONE.sage : specialNotesStatus === 'REJECTED' ? STATUS_TONE.error : STATUS_TONE.gold).bg,
                        color: (specialNotesStatus === 'APPROVED' ? STATUS_TONE.sage : specialNotesStatus === 'REJECTED' ? STATUS_TONE.error : STATUS_TONE.gold).color,
                      }}
                    >
                      {specialNotesStatus === 'APPROVED' ? ed.notesApproved : specialNotesStatus === 'REJECTED' ? ed.notesRejected : <><Icon name="clock" size={14} style={INLINE_ICON_STYLE} /> {ed.notesPending}</>}
                    </div>
                  )}
                  {specialNotesStatus === 'REJECTED' && specialNotesRejectionReason && (
                    <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-error-bright)', marginBottom: 'var(--afa-space-2)' }}>
                      {ed.rejectionReason.replace('{reason}', specialNotesRejectionReason)}
                    </p>
                  )}
                  {specialNotesStatus === 'APPROVED' && specialNotes !== specialNotesOriginal && (
                    <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-brown-gold)', marginBottom: 'var(--afa-space-2)' }}>
                      {ed.notesReReview}
                    </p>
                  )}

                  <textarea
                    value={specialNotes}
                    onChange={(e) => setSpecialNotes(e.target.value.slice(0, SPECIAL_NOTES_MAX_LENGTH))}
                    maxLength={SPECIAL_NOTES_MAX_LENGTH}
                    rows={3}
                    placeholder={f.specialNotesPlaceholder}
                    style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
                  />
                  <p style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-primary)', opacity: 0.4, marginTop: 'var(--afa-space-1)', textAlign: 'right' }}>
                    {specialNotes.length}/{SPECIAL_NOTES_MAX_LENGTH}
                  </p>
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-2)', marginTop: 'var(--afa-space-14px)', fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>
                <input type="checkbox" data-afa-competition-toggle checked={isCompetitionShow} onChange={(e) => setIsCompetitionShow(e.target.checked)} />
                {f.competitionToggle}
              </label>

              {isCompetitionShow && (
                <div style={{ marginTop: 'var(--afa-space-4)', padding: 'var(--afa-space-5)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 'var(--afa-space-3)', marginBottom: 'var(--afa-space-4)' }}>
                    <div>
                      <label style={labelStyle}>{f.prizeFirst}</label>
                      <input data-afa-prize="1" style={inputStyle} value={competitionPrizeFirst} onChange={(e) => setCompetitionPrizeFirst(e.target.value)} placeholder={f.prizeFirstPlaceholder} />
                    </div>
                    <div>
                      <label style={labelStyle}>{f.prizeSecond}</label>
                      <input data-afa-prize="2" style={inputStyle} value={competitionPrizeSecond} onChange={(e) => setCompetitionPrizeSecond(e.target.value)} placeholder={f.optional} />
                    </div>
                    <div>
                      <label style={labelStyle}>{f.prizeThird}</label>
                      <input data-afa-prize="3" style={inputStyle} value={competitionPrizeThird} onChange={(e) => setCompetitionPrizeThird(e.target.value)} placeholder={f.optional} />
                    </div>
                  </div>

                  <div style={{ marginBottom: 'var(--afa-space-6)' }}>
                    <label style={labelStyle}>{ed.celebrityAttending}</label>
                    <p style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-primary)', opacity: 0.55, marginBottom: 'var(--afa-space-10px)' }}>
                      {ed.celebrityHint}
                    </p>
                    {(event?.celebrities || []).map((c) => (
                      <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-10px)', marginBottom: 'var(--afa-space-2)', padding: 'var(--afa-space-2) var(--afa-space-10px)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-md)' }}>
                        {c.photoUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={c.photoUrl} alt={c.name} style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover' }} />
                        )}
                        <span style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, flex: 1 }}>{c.name}</span>
                        <span style={{
                          fontSize: 'var(--afa-text-caption)', fontWeight: 700, padding: '3px var(--afa-space-2)', borderRadius: 'var(--afa-radius-pill)', textTransform: 'uppercase', // token-ok(spacing-literal): 3px odd value, no exact token (GEN-2609-107)
                          background: (c.status === 'ACCEPTED' ? STATUS_TONE.sage : c.status === 'DECLINED' ? STATUS_TONE.orange : STATUS_TONE.gold).bg,
                          color: (c.status === 'ACCEPTED' ? STATUS_TONE.sage : c.status === 'DECLINED' ? STATUS_TONE.orange : STATUS_TONE.gold).color,
                        }}>
                          {inviteStatusLabel(c.status)}
                        </span>
                        <RemoveRowButton onClick={() => removeCelebrity(c.id)} label={ed.remove} />
                      </div>
                    ))}
                    <div style={{ position: 'relative' }}>
                      <input
                        style={inputStyle}
                        value={celebritySearch}
                        onChange={(e) => searchCelebrityCandidates(e.target.value)}
                        placeholder={ed.searchToInvite}
                        disabled={celebrityInviting}
                      />
                      {celebritySearchResults.length > 0 && (
                        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--afa-surface-raised)', border: '1px solid var(--afa-shadow)', borderRadius: 'var(--afa-radius-md)', marginTop: 'var(--afa-space-1)', zIndex: 10, maxHeight: '200px', overflowY: 'auto' }}>
                          {celebritySearchResults.map((u) => (
                            <Button
                              key={u.id}
                              variant="menu-row"
                              type="button"
                              onClick={() => inviteCelebrity(u.id)}
                              disabled={celebrityInviting}
                            >
                              {u.displayName || u.name}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label style={labelStyle}>{ed.panelists}</label>
                    <p style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-primary)', opacity: 0.55, marginBottom: 'var(--afa-space-10px)' }}>
                      {ed.panelistsHint}
                    </p>
                    {(event?.panelists || []).map((p) => (
                      <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-10px)', marginBottom: 'var(--afa-space-2)', padding: 'var(--afa-space-2) var(--afa-space-10px)', background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-md)' }}>
                        {p.photoUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.photoUrl} alt={p.name} style={{ width: '32px', height: '32px', borderRadius: 'var(--afa-radius-sm)', objectFit: 'cover' }} />
                        )}
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600 }}>{p.name}</div>
                          {p.bio && <div style={{ fontSize: 'var(--afa-text-micro)', opacity: 0.6 }}>{p.bio}</div>}
                        </div>
                        <span style={{
                          fontSize: 'var(--afa-text-caption)', fontWeight: 700, padding: '3px var(--afa-space-2)', borderRadius: 'var(--afa-radius-pill)', textTransform: 'uppercase', // token-ok(spacing-literal): 3px odd value, no exact token (GEN-2609-107)
                          background: (p.status === 'ACCEPTED' ? STATUS_TONE.sage : p.status === 'DECLINED' ? STATUS_TONE.orange : STATUS_TONE.gold).bg,
                          color: (p.status === 'ACCEPTED' ? STATUS_TONE.sage : p.status === 'DECLINED' ? STATUS_TONE.orange : STATUS_TONE.gold).color,
                        }}>
                          {inviteStatusLabel(p.status)}
                        </span>
                        <RemoveRowButton onClick={() => removePanelist(p.id)} label={ed.remove} />
                      </div>
                    ))}
                    <input
                      style={{ ...inputStyle, marginBottom: 'var(--afa-space-2)' }}
                      value={panelistBioDraft}
                      onChange={(e) => setPanelistBioDraft(e.target.value)}
                      placeholder={ed.panelistBioPlaceholder}
                    />
                    <div style={{ position: 'relative' }}>
                      <input
                        style={inputStyle}
                        value={panelistSearch}
                        onChange={(e) => searchPanelistCandidates(e.target.value)}
                        placeholder={ed.searchToInvite}
                        disabled={panelistInviting}
                      />
                      {panelistSearchResults.length > 0 && (
                        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--afa-surface-raised)', border: '1px solid var(--afa-shadow)', borderRadius: 'var(--afa-radius-md)', marginTop: 'var(--afa-space-1)', zIndex: 10, maxHeight: '200px', overflowY: 'auto' }}>
                          {panelistSearchResults.map((u) => (
                            <Button
                              key={u.id}
                              variant="menu-row"
                              type="button"
                              onClick={() => invitePanelist(u.id)}
                              disabled={panelistInviting}
                            >
                              {u.displayName || u.name}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ marginTop: 'var(--afa-space-6)', paddingTop: 'var(--afa-space-5)', borderTop: '1px solid var(--afa-tint-10)' }}>
                    <label style={labelStyle}>{ed.voteWeighting}</label>
                    <p style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-primary)', opacity: 0.55, marginBottom: 'var(--afa-space-10px)' }}>
                      {ed.voteWeightingHint}
                    </p>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 'var(--afa-space-10px)', marginBottom: 'var(--afa-space-10px)' }}>
                      <div>
                        <label style={{ fontSize: 'var(--afa-text-micro)', fontWeight: 700, color: 'var(--afa-fill-solid)', display: 'block', marginBottom: 'var(--afa-space-1)', textTransform: 'uppercase' }}>{ed.voteAudience}</label>
                        <input
                          type="number"
                          style={inputStyle}
                          value={audienceVoteWeight}
                          onChange={(e) => setAudienceVoteWeight(e.target.value)}
                          placeholder="80"
                          min={50}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: 'var(--afa-text-micro)', fontWeight: 700, color: 'var(--afa-fill-solid)', display: 'block', marginBottom: 'var(--afa-space-1)', textTransform: 'uppercase' }}>{ed.votePanelist}</label>
                        <input
                          type="number"
                          style={inputStyle}
                          value={panelistVoteWeight}
                          onChange={(e) => setPanelistVoteWeight(e.target.value)}
                          placeholder="10"
                          min={0}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: 'var(--afa-text-micro)', fontWeight: 700, color: 'var(--afa-fill-solid)', display: 'block', marginBottom: 'var(--afa-space-1)', textTransform: 'uppercase' }}>{ed.voteCelebrity}</label>
                        <input
                          type="number"
                          style={inputStyle}
                          value={celebrityVoteWeight}
                          onChange={(e) => setCelebrityVoteWeight(e.target.value)}
                          placeholder="10"
                          min={0}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 'var(--afa-space-2)' }}>
                      <Button
                        variant="primary"
                        size="md"
                        fullWidth={false}
                        type="button"
                        onClick={() => saveVoteWeights(false)}
                        disabled={voteWeightSaving || !audienceVoteWeight || !panelistVoteWeight || !celebrityVoteWeight}
                        style={{ opacity: voteWeightSaving || !audienceVoteWeight || !panelistVoteWeight || !celebrityVoteWeight ? 0.5 : 1 }}
                      >
                        {voteWeightSaving ? ed.saving : ed.saveOverride}
                      </Button>
                      <Button
                        variant="outline-neutral"
                        size="md"
                        fullWidth={false}
                        type="button"
                        onClick={() => saveVoteWeights(true)}
                        disabled={voteWeightSaving}
                      >
                        {ed.usePlatformDefault}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            <section style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-5)' }}>
                {f.seatsAndPrice}
              </h2>

              {usingTierPricing ? (
                <div style={{ marginBottom: 'var(--afa-space-18px)' }}>
                  <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-14px)' }}>
                    {f.sectionsFromSeatMap.replace('{venue}', selectedVenue?.name ?? '')}
                  </p>
                  {selectedVenue?.seatingMode === 'NUMBERED' && selectedVenue.seats && (
                    <SeatLayoutPreview seats={selectedVenue.seats} zoneOrder={Array.from(new Set(venueSections.map((s) => s.name)))} title={f.layoutPreview} mainLabel={f.mainLevel} />
                  )}
                  {venueLevels.map((lvl) => (
                    <div key={lvl || '__single__'} style={{ marginBottom: venueLevels.length > 1 ? 'var(--afa-space-10px)' : 0 }}>
                      {venueLevels.length > 1 && (
                        <div style={{ fontSize: 'var(--afa-text-small)', fontWeight: 700, color: 'var(--afa-text-primary)', opacity: 0.6, textTransform: 'uppercase', letterSpacing: '0.04em', marginTop: 'var(--afa-space-10px)', marginBottom: 'var(--afa-space-1)' }}>
                          {lvl || f.mainLevel}
                        </div>
                      )}
                      {venueSections.filter((s) => (s.level || '') === lvl).map((s) => (
                        <div key={tierKey(s)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--afa-space-3)', padding: 'var(--afa-space-3) 0', borderBottom: '1px solid var(--afa-tint-06)' }}>
                          <div>
                            <div style={{ fontSize: 'var(--afa-text-body)', fontWeight: 600, color: 'var(--afa-text-primary)', display: 'flex', alignItems: 'center', gap: 'var(--afa-space-6px)' }}>
                              {selectedVenue?.seatingMode === 'NUMBERED' && (
                                <span style={{ width: '9px', height: '9px', borderRadius: 'var(--afa-radius-xs)', background: colorForZone(s.name, Array.from(new Set(venueSections.map((v) => v.name)))), display: 'inline-block', flexShrink: 0 }} />
                              )}
                              {s.name}
                            </div>
                            <div style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>{seatsText(locale, f, Number(s.seats) || 0)}</div>
                          </div>
                          {!isFree ? (
                            <input
                              type="number"
                              value={tierPrices[tierKey(s)] || ''}
                              data-afa-edit-field="ticketTiers"
                              aria-invalid={!!fieldError('ticketTiers') && (!tierPrices[tierKey(s)] || Number(tierPrices[tierKey(s)]) <= 0)}
                              onChange={(e) => setTierPrices((prev) => ({ ...prev, [tierKey(s)]: e.target.value }))}
                              min="0"
                              placeholder={f.pricePlaceholder}
                              style={{ ...inputStyle, width: '120px' }}
                            />
                          ) : (
                            <span style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>{f.free}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                  <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.5, marginTop: 'var(--afa-space-14px)' }}>
                    {f.totalCapacity.replace('{seats}', seatsText(locale, f, venueSections.reduce((sum, s) => sum + (Number(s.seats) || 0), 0))).replace('{sections}', sectionsText(locale, f, venueSections.length))}
                  </p>
                  <EventLimitFieldError testId="event-limit-error-tiers" message={fieldError('ticketTiers')} />
                </div>
              ) : (
                <div style={{ marginBottom: 'var(--afa-space-18px)' }}>
                  <label style={labelStyle}>{f.totalSeatsLabel}</label>
                  <input type="number" name="totalSeats" value={formData.totalSeats} onChange={handleChange} min="1" style={inputStyle} required data-afa-edit-field="totalSeats" aria-invalid={!!fieldError('totalSeats')} />
                  <EventLimitFieldError testId="event-limit-error-seats" message={fieldError('totalSeats')} />
                </div>
              )}

              <div style={{ marginBottom: 'var(--afa-space-18px)' }}>
                <label style={labelStyle}>{f.plusOnes} <span style={{ fontWeight: 400, opacity: 0.6 }}>{f.optionalParen}</span></label>
                <input data-afa-plus-ones-required type="number" value={plusOnesRequired} onChange={handlePlusOnesRequiredChange} min="0" max="20" style={{ ...inputStyle, maxWidth: '120px' }} />
                <p style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-primary)', opacity: 0.5, marginTop: 'var(--afa-space-1)' }}>
                  {ed.plusOnesHint}
                </p>
                {!ticketsOpenForPlusOnes && (
                  <div data-afa-plus-ones-tickets-soon style={{ marginTop: 'var(--afa-space-1)' }}>
                    <WaveSoonNote wave="W3" compact>{tr.launchWaves.ticketsSoon}</WaveSoonNote>
                  </div>
                )}
                {Number(plusOnesRequired) > 0 && (
                  <>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-2)', marginTop: 'var(--afa-space-10px)', fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>
                      <input type="checkbox" data-afa-plus-one-audience-only checked={plusOneAudienceOnly} onChange={(e) => setPlusOneAudienceOnly(e.target.checked)} />
                      {f.plusOneAudienceOnly}
                    </label>
                    <p style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-primary)', opacity: 0.5, marginTop: 'var(--afa-space-1)' }}>{ed.plusOneAudienceOnlyHint}</p>
                  </>
                )}
              </div>

              <PaymentModePicker value={paymentMode} onChange={setPaymentMode} paidEnabled={paidBookingsEnabled === true} />

              {!isFree && !usingTierPricing && (
                <div>
                  <label style={labelStyle}>{f.ticketPriceLabel}</label>
                  <input type="number" value={ticketPrice} onChange={(e) => setTicketPrice(e.target.value)} min="0" style={inputStyle} data-afa-edit-field="ticketPrice" aria-invalid={!!fieldError('ticketPrice')} />
                  <EventLimitFieldError testId="event-limit-error-price" message={fieldError('ticketPrice')} />
                </div>
              )}
            </section>

            <section style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-6px)' }}>
                {f.paymentTerms}
              </h2>
              <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-18px)' }}>
                {ed.paymentTermsHint}
              </p>
              <div style={{ display: 'flex', gap: 'var(--afa-space-2)', marginBottom: 'var(--afa-space-10px)' }}>
                {([
                  { value: 'FREE', label: f.compFree },
                  { value: 'PAID', label: f.compPaid },
                  { value: 'BUY_IN', label: f.compBuyIn },
                ] as const).map((opt) => (
                  <Button
                    key={opt.value}
                    variant="toggle-box"
                    size="md"
                    fullWidth={false}
                    selected={defaultCompensationType === opt.value}
                    type="button"
                    disabled={paymentTypeBlocked(opt.value, directOpen) && defaultCompensationType !== opt.value}
                    aria-disabled={paymentTypeBlocked(opt.value, directOpen) && defaultCompensationType !== opt.value || undefined}
                    style={paymentTypeBlocked(opt.value, directOpen) && defaultCompensationType !== opt.value ? WAVE_BLOCKED_CONTROL_STYLE : undefined}
                    data-afa-comp-option={opt.value}
                    onClick={() => setDefaultCompensationType(opt.value)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
              {!directOpen && (
                <div style={{ marginBottom: 'var(--afa-space-10px)' }}>
                  <WaveSoonNote wave="W2" compact>{tr.launchWaves.paidSlotsSoon}</WaveSoonNote>
                </div>
              )}
              {defaultCompensationType === 'PAID' && (
                <input type="number" value={defaultFeeAmount} onChange={(e) => setDefaultFeeAmount(e.target.value)} min="0" max="10000000" placeholder={f.feePlaceholder} style={{ ...inputStyle, maxWidth: '200px' }} data-afa-edit-field="defaultFeeAmount" aria-invalid={!!fieldError('defaultFeeAmount')} />
              )}
              <EventLimitFieldError testId="event-edit-error-fee" message={fieldError('defaultFeeAmount')} />
              {defaultCompensationType === 'BUY_IN' && (
                <input type="number" value={defaultBuyInAmount} onChange={(e) => setDefaultBuyInAmount(e.target.value)} min="0" placeholder={f.buyInPlaceholder} style={{ ...inputStyle, maxWidth: '200px' }} data-afa-edit-field="defaultBuyInAmount" aria-invalid={!!fieldError('defaultBuyInAmount')} />
              )}
              <EventLimitFieldError testId="event-edit-error-buyin" message={fieldError('defaultBuyInAmount')} />
              {defaultCompensationType === 'BUY_IN' && loadedCompType !== null && (
                <ArtistBuyInModePicker value={artistPaymentMode} onChange={setArtistPaymentMode} applyDefault={loadedCompType !== 'BUY_IN'} />
              )}
            </section>

            <section style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-28px)', marginBottom: 'var(--afa-space-5)', border: '1px solid var(--afa-tint-08)' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-6px)' }}>
                {f.venue}
              </h2>
              <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-18px)' }}>
                {ed.changeVenueHint}
              </p>

              <div style={{ marginBottom: venueId ? 'var(--afa-space-18px)' : 0 }}>
                <label style={labelStyle}>{f.venue}</label>
                <select data-afa-venue-select value={venueId} onChange={(e) => setVenueId(e.target.value)} style={inputStyle} disabled={venuePaidLocked}>
                  <option value="">{f.noVenueSelected}</option>
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>{f.venueOption.replace('{name}', v.name).replace('{city}', v.city).replace('{seats}', seatsText(locale, f, v.capacity))}</option>
                  ))}
                </select>
              </div>

              {venueId && (
                <div>
                  {venueId !== originalVenueId && (selectedVenue?.rateType === 'HOURLY' || selectedVenue?.rateType === 'DAILY') && (
                    <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-md)', padding: 'var(--afa-space-3) var(--afa-space-14px)', marginBottom: 'var(--afa-space-10px)' }}>
                      <div data-afa-rate-note style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.6, marginBottom: 'var(--afa-space-2px)' }}>
                        {selectedVenue.rateType === 'HOURLY' ? f.hourlyRate : f.dailyRate}
                        {suggestedAmountNote && ` · ${suggestedAmountNote}`}
                      </div>
                      <div style={{ fontSize: 'var(--afa-text-lead)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>
                        {suggestedAmount !== null ? formatINR(suggestedAmount) : f.setDateTimeToCalculate}
                      </div>
                    </div>
                  )}
                  <label style={labelStyle}>{f.offerAmount} {venueId !== originalVenueId && <span style={{ fontWeight: 400, opacity: 0.6 }}>{f.offerAmountPrefilledHint}</span>}</label>
                  <input type="number" value={bookingAmount} onChange={(e) => setBookingAmount(e.target.value)} min="0" max="10000000" style={inputStyle} data-afa-edit-field="bookingAmount" aria-invalid={!!fieldError('bookingAmount')} />
                  {/* The wave note below already says it; no second line for that one. */}
                  <EventLimitFieldError testId="event-edit-error-offer" message={venueAmountBlockedByWave ? null : fieldError('bookingAmount')} />
                  {venueAmountBlockedByWave && (
                    <div style={{ marginTop: 'var(--afa-space-2)' }}>
                      <WaveSoonNote wave="W2" compact>{tr.launchWaves.paidVenueSoonNote}</WaveSoonNote>
                    </div>
                  )}
                </div>
              )}
            </section>

            <div data-afa-action-row style={{ display: 'flex', gap: 'var(--afa-space-3)', alignItems: 'center', flexWrap: 'wrap' }}>
              <Button
                data-afa-save-event
                variant="primary"
                size="lg"
                fullWidth={false}
                type="button"
                disabled={saving}
                onClick={() => { setSavingAction('publish'); save(publishFlagForEditSave(event.status, 'publish')) }}
                style={{ opacity: saving ? 0.6 : 1 }}
              >
                {saveButtonLabel('publish', saving ? savingAction : null, event.status === 'APPROVED' ? ed.saveChanges : ed.saveAndPublish, ed.saving)}
              </Button>
              {event.status !== 'APPROVED' && (
                <Button
                  variant="outline-neutral"
                  size="lg"
                  fullWidth={false}
                  type="button"
                  disabled={saving}
                  onClick={() => { setSavingAction('draft'); save(publishFlagForEditSave(event.status, 'draft')) }}
                >
                  {saveButtonLabel('draft', saving ? savingAction : null, f.saveDraft, tr.common.savingDraft)}
                </Button>
              )}
              <Link href={`/dashboard/organiser/events/${id}`} style={{ fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)', opacity: 0.6, textDecoration: 'none' }}>
                {f.cancel}
              </Link>
            </div>
          </form>
        </div>
      </main>
    </>
  )
}
