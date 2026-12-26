"use client"
import { payAtEntryCopy } from "@/lib/pay-at-entry-copy"
import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { currentPathForVerify, verifyNowAction } from "@/lib/phone-gate"
import { useSession } from "next-auth/react"
import SiteNav from "@/components/SiteNav"
import Button from "@/components/ui/Button"
import AuthPromptSheet from "@/components/AuthPromptSheet"
import AudienceChoiceVoting from "@/components/AudienceChoiceVoting"
import { EventPoster, EventTypeBadge, SeatStateDot } from "@/components/EventCard"
import { CalendarIcon, ClockIcon, PinIcon, TrophyIcon, DressCodeIcon, VibeIcon, SurpriseIcon, AgeIcon } from "@/components/icons/EventIcons"
import { FacilityIcon } from "@/components/icons/VenueIcons"
import { formatEventTimeRange } from "@/lib/eventTime"
import { useLocale } from "@/lib/i18n/translate"
import { EVENT_TERMS_CHECKLIST, REFUND_POLICY_LINK } from "@/lib/event-terms"
import { formatDate } from "@/lib/format-date"
import { priceHintWhileClosed } from "@/lib/launch-waves-ui"
import { formatVenueAddress } from "@/lib/venue-address"
import { istInstant } from '@/lib/event-instant'

interface Review {
  id: string
  rating: number
  comment: string | null
  createdAt: string
  user: { name: string; displayName: string | null }
  reply: { text: string; author: { name: string; displayName: string | null } } | null
}

interface Performer {
  id: string
  slot: number
  duration: number
  artist: {
    bio?: string | null
    genre: string[]
    styleTag: string[]
    user: { name: string; displayName: string | null; avatar?: string | null }
  }
  reviews: Review[]
  // Reputation epic §4 - per-show Hype Score, live-computed server-side.
  // Null until the show has been over 2hrs AND has 5+ reviews - the
  // client just hides the stat when it's null, no eligibility logic here.
  hypeScore?: number | null
}

interface TicketTier {
  id: string
  sectionName: string
  price: number
  totalSeats: number
}

interface EventData {
  id: string
  title: string
  description: string
  type: string
  date: string
  startTime: string
  endTime: string
  isFree: boolean
  ticketPrice: number | null
  // D1 - FREE | PAY_AT_ENTRY | ONLINE
  paymentMode?: string
  totalSeats: number
  availableSeats: number
  maxSeatsPerBooking: number
  dresscode?: string | null
  vibe?: string | null
  surpriseAct: boolean
  plusOnesRequired: number
  termsChecklist?: string[]
  specialNotes?: string | null
  specialNotesStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED'
  ageLimit?: string | null
  posterImage?: string | null
  venue: { name: string; address: string; city: string; facilities: string[]; seatingMode?: 'GENERAL_ADMISSION' | 'NUMBERED' } | null
  organiser: { id: string; orgName: string } | null
  lineup: Performer[]
  ticketTiers: TicketTier[]
  isCompetitionShow?: boolean
  competitionPrizeFirst?: string | null
  competitionPrizeSecond?: string | null
  competitionPrizeThird?: string | null
  celebrities?: { id: string; name: string; photoUrl: string | null }[]
  panelists?: { id: string; name: string; bio: string | null; photoUrl: string | null }[]
}

// Small eyebrow-style section label, matching the export's <Eyebrow>
// (bits.tsx) - amber mono uppercase, reused for every section heading
// below ("The fine print" / "The lineup" / "Competition Show" /
// "Venue facilities") instead of the old bigger serif <h2>/<h3> mix.
function SectionEyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.22em", color: "var(--afa-amber)" }}>
      {children}
    </span>
  )
}

function MetaTile({ icon: Icon, label, value }: { icon: (p: { style?: React.CSSProperties }) => React.ReactElement; label: string; value: string }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: "var(--afa-space-3)", borderTop: "1px solid var(--afa-tint-10)", padding: "var(--afa-space-4) 0" }}>
      <Icon style={{ width: "20px", height: "20px", marginTop: "var(--afa-space-2px)", flexShrink: 0, color: "var(--afa-amber)" }} />
      <div>
        <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-caption)", textTransform: "uppercase", letterSpacing: "0.2em", color: "var(--afa-text-muted)" }}>{label}</div>
        <div style={{ marginTop: "var(--afa-space-1)", fontSize: "var(--afa-text-body)", color: "var(--afa-text-soft)" }}>{value}</div>
      </div>
    </div>
  )
}

// Export's HypeStat (EventDetail.tsx) - a short amber progress bar + the
// raw number, not a fire emoji. Hype Score is 0-100-ish in practice
// (computeHypeScore averages 0-5-star ratings scaled up) - clamp defends
// the bar width against any future scale change without needing to
// touch this component again.
function HypeStat({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-2)" }}>
      <div style={{ width: "64px", height: "4px", borderRadius: "var(--afa-radius-xs)", overflow: "hidden", background: "var(--afa-tint-10)" }}>
        <div style={{ height: "100%", borderRadius: "var(--afa-radius-xs)", background: "var(--afa-amber)", width: `${pct}%` }} />
      </div>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)" }}>{value.toFixed(1)}</span>
    </div>
  )
}

// Same date+startTime instant-comparison pattern used by the booking
// guard (POST /api/bookings) and the events listing page's tab split.
// FIX-1 (24 Dec 2026): read in India time, whatever the device's zone.
function isPastEvent(e: { date: string; startTime: string }): boolean {
  return istInstant(e.date, e.startTime, '00:00').getTime() <= Date.now()
}

// S1b-b2 - bookingSoon: which "opening soon" state replaces the Book button
// ("W3" = launch wave W3 closed -> "Tickets open soon", wins over "PAID" =
// paid bookings switched off -> "Booking opens soon"); decided server-side
// by bookingSoonState() in src/lib/launch-waves-ui.ts.
// GET/POST /api/performances/[id]/plus-ones (src/lib/plus-one.ts).
// supportingArtist / isOwnPerformance - BUG-2612-017.
type PlusOneRowStatus = {
  required: number
  confirmedCount: number
  alreadyConfirmed: boolean
  fulfilled: boolean
  supportingArtist?: { performanceId: string; name: string | null } | null
  isOwnPerformance?: boolean
  // BUG-2612-017 rule 2: the signed-in user is on this event's lineup.
  isPerforming?: boolean
  // BUG-2612-017 rule 3: organiser's audience-only switch is on and the
  // signed-in user has an artist profile.
  audienceOnlyBlocked?: boolean
}

export default function EventDetailPage({ event, canReview, bookingSoon = null, cancelled = null }: { event: EventData | null; canReview: boolean; bookingSoon?: "W3" | "PAID" | "VENUE" | null; cancelled?: { title: string; date: string; auto?: boolean } | null }) {
  const bookingPaused = bookingSoon !== null
  // B9-5 (23 Dec) - venue lost: sales paused, so no section/seat/spots counts,
  // just the message, what ticket holders can expect, and a message-only sticky bar.
  const venuePaused = bookingSoon === "VENUE"
  const { t: tr, locale } = useLocale()
  const router = useRouter()
  const { data: session, status } = useSession()
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, { rating: number; comment: string }>>({})
  const [reviewSubmitting, setReviewSubmitting] = useState<string | null>(null)
  const [reviewError, setReviewError] = useState("")
  const [submittedReviews, setSubmittedReviews] = useState<Record<string, Review>>({})
  const [reviewAuthTarget, setReviewAuthTarget] = useState<string | null>(null)
  const [plusOneStatus, setPlusOneStatus] = useState<Record<string, PlusOneRowStatus>>({})
  const [plusOneBusy, setPlusOneBusy] = useState<string | null>(null)
  const [plusOneAuthTarget, setPlusOneAuthTarget] = useState<string | null>(null)
  // GEN-2609-004 - split off from the old shared `bookingError` state, which
  // this used to piggyback on (confirmPlusOne set it, but its only render
  // site lived inside the booking panel below - now moved to
  // /events/[id]/seats). Needs its own state + render site here or a
  // failed plus-one confirmation would go silently invisible.
  // BUG-2612-017: the error belongs to the row that was tapped only.
  const [plusOneError, setPlusOneError] = useState<{ performanceId: string; message: string; verifyHref?: string } | null>(null)
  // Display name the server sent; without one, the name the lineup already
  // shows for that row.
  const supportingName = (a: { performanceId: string; name: string | null }) => {
    if (a.name) return a.name
    const row = event?.lineup.find((l) => l.id === a.performanceId)
    return row ? row.artist.user.displayName || row.artist.user.name : ""
  }

  // Live-caught (28 Jul): browser back/forward navigation always serves
  // the Router Cache's snapshot of this page regardless of staleTimes
  // config - confirmed showing "212 of 212 seats" after 6 real seats had
  // already been CONFIRMED-booked against this exact event, only fixed
  // by a hard refresh. The seat picker below self-heals (it fetches
  // fresh from GET /api/events/[id]/seats on its own mount), but the
  // server-computed availableSeats/totalSeats header does not. A single
  // router.refresh() on mount busts the cache and re-renders the server
  // component with live data on every visit, however the user arrived.
  useEffect(() => {
    router.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!event || event.plusOnesRequired === 0) return
    event.lineup.forEach((p) => {
      fetch(`/api/performances/${p.id}/plus-ones`)
        .then((res) => res.json())
        .then((data) => setPlusOneStatus((prev) => ({ ...prev, [p.id]: data })))
        .catch(() => {})
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?.id])

  // BUG-2609-076 part 4 - one orange "Select tickets" at a time on a phone:
  // the sticky bottom bar hides while the in-page price card's button is
  // on screen and comes back once it scrolls out. A callback ref (state)
  // because the button only mounts when booking is open.
  const [heroCta, setHeroCta] = useState<HTMLAnchorElement | null>(null)
  const [heroCtaInView, setHeroCtaInView] = useState(false)
  useEffect(() => {
    if (!heroCta || typeof IntersectionObserver === "undefined") {
      setHeroCtaInView(false)
      return
    }
    const io = new IntersectionObserver(([entry]) => setHeroCtaInView(entry.isIntersecting))
    io.observe(heroCta)
    return () => io.disconnect()
  }, [heroCta])

  const confirmPlusOne = async (performanceId: string) => {
    if (status !== "authenticated") {
      setPlusOneAuthTarget(performanceId)
      return
    }
    setPlusOneBusy(performanceId)
    setPlusOneError(null)
    try {
      const res = await fetch(`/api/performances/${performanceId}/plus-ones`, { method: "POST" })
      const data = await res.json()
      if (res.ok) {
        // BUG-2612-017: every other row learns at once that this person is
        // now someone's +1 (their buttons give way to the quiet line).
        setPlusOneStatus((prev) => {
          const next: Record<string, PlusOneRowStatus> = {}
          for (const [id, row] of Object.entries(prev)) next[id] = { ...row, supportingArtist: data.supportingArtist ?? null }
          next[performanceId] = data
          return next
        })
      } else {
        // BUG-2612-018 - a phone-gate 403 gets a "Verify now" link.
        setPlusOneError({ performanceId, message: data.error || tr.eventDetailPage.plusOneRetryError, verifyHref: verifyNowAction(data, tr.addPhone.verifyNowAction, currentPathForVerify())?.href })
      }
    } finally {
      setPlusOneBusy(null)
    }
  }

  const submitReview = async (performanceId: string) => {
    if (!event) return
    const draft = reviewDrafts[performanceId]
    if (!draft?.rating) {
      setReviewError(tr.eventDetailPage.pickRatingFirst)
      return
    }
    if (status === "loading") {
      return
    }
    if (status !== "authenticated") {
      setReviewAuthTarget(performanceId)
      return
    }
    setReviewSubmitting(performanceId)
    setReviewError("")
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: event.id, performanceId, rating: draft.rating, comment: draft.comment }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || tr.eventDetailPage.reviewFailed)
      setSubmittedReviews((prev) => ({ ...prev, [performanceId]: data }))
    } catch (err: any) {
      setReviewError(err.message)
    } finally {
      setReviewSubmitting(null)
    }
  }

  if (!event) {
    return (
      <main style={{ minHeight: "100vh", background: "var(--afa-surface-page)", fontFamily: "var(--font-sans)" }}>
        <SiteNav backHref="/events" backLabel={tr.nav.backToEvents} />
        {cancelled ? (
          // BUG-2612-054 - an organiser-cancelled event: a banner, no booking.
          <div data-afa-event-cancelled style={{ maxWidth: "760px", margin: "0 auto", padding: "var(--afa-space-48px) var(--afa-space-6)", color: "var(--afa-text-primary)" }}>
            <h1 style={{ fontSize: "var(--afa-text-title)", margin: "0 0 var(--afa-space-2)" }}>{cancelled.title}</h1>
            <p style={{ margin: "0 0 var(--afa-space-4)", color: "var(--afa-text-muted)" }}>{formatDate(cancelled.date, "medium", locale)}</p>
            <div role="status" data-afa-cancelled-by={cancelled.auto ? "auto" : "organiser"} style={{ padding: "var(--afa-space-4)", borderRadius: "var(--afa-radius-md)", background: "var(--afa-error-tint)", color: "var(--afa-error-bright)", fontWeight: 600 }}>
              {cancelled.auto ? tr.eventDetailPage.cancelledAutomatically : tr.eventDetailPage.cancelledByOrganiser}
            </div>
          </div>
        ) : (
          <div style={{ maxWidth: "760px", margin: "0 auto", padding: "var(--afa-space-48px) var(--afa-space-6)", color: "var(--afa-text-primary)" }}>{tr.eventDetailPage.notFound}</div>
        )}
      </main>
    )
  }

  const typeKey = (event.type in tr.eventTypes ? event.type : "OPEN_MIC") as keyof typeof tr.eventTypes
  const typeLabel = tr.eventTypes[typeKey]
  const isPast = isPastEvent(event)
  // GEN-2609-011 - shared by the hero booking box and the mobile sticky
  // CTA bar below, so the two stay in sync instead of drifting apart as
  // two copies of the same ternary. Reuses existing tr.eventDetailPage
  // strings only - no new dictionary keys, per the standing i18n rule
  // (11 locales required for any new user-facing string).
  // D1 - pay at entry: the audience reserves here and pays the named
  // organiser at the venue; AFA never collects.
  const isPayAtEntry = event.paymentMode === 'PAY_AT_ENTRY' && !event.isFree
  const closedPriceHint = priceHintWhileClosed({
    bookingPaused,
    isFree: event.isFree,
    isPayAtEntry,
    tierPrices: event.ticketTiers.map((t) => t.price),
  })
  const payAtEntryPrice =
    event.ticketPrice ||
    (event.ticketTiers.length > 0 ? Math.min(...event.ticketTiers.map((t) => t.price)) : 0)
  // BUG-2612-044/050 - short headline (fits the sticky bar on one line);
  // who to pay goes on the card's small line below it.
  const payAtEntry = payAtEntryCopy(tr.payAtEntry, payAtEntryPrice, event.organiser?.orgName)
  const priceLabel = isPayAtEntry
    ? payAtEntry.headline
    : event.isFree
    ? tr.eventDetailPage.freeEntry
    : event.ticketTiers.length > 0
    ? // BUG-2609-075 - a numbered map is picked seat by seat
      event.venue?.seatingMode === 'NUMBERED'
      ? tr.eventDetailPage.chooseSeats
      : tr.eventDetailPage.chooseSection
    : event.ticketPrice
    ? `₹${event.ticketPrice} / ${tr.eventDetailPage.seatSingular}`
    : tr.eventDetailPage.priceTBD

  // GEN-2608-077 - full rebuild against the approved Figma Make export
  // (EventDetail.tsx). The export is a single flowing scroll (hero ->
  // fine print -> lineup -> prizes -> facilities), not the old tabbed
  // Overview/Lineup/Venue layout - removed the tab switcher entirely
  // to match. The real content the tabs used to hold (description +
  // organiser link, event terms/refund policy/special note, competition
  // voting, reviews, plus-ones) is real functionality beyond the
  // export's own mockup scope, folded into the section it thematically
  // belongs to instead of dropped: description sits right under the
  // title (export's own `blurb` slot), terms/refund/special-note join
  // "The fine print" section, competition voting joins the prizes
  // section, venue name/address moved into the hero's when/where block
  // (matching the export exactly) with facilities as their own closing
  // section. The real interactive booking panel (seat/tier picker, fee
  // slider, Book button) replaces the export's static price+button box
  // in place - a real multi-state flow like that can't be a single
  // static button, so it lives inside the same bordered box the export
  // uses for its CTA, not as a separate sidebar.
  return (
    <main style={{ minHeight: "100vh", background: "var(--afa-surface-page)", fontFamily: "var(--font-sans)" }}>
      <style>{`
        .afa-event-detail-container { max-width: 1152px; margin: 0 auto; padding: var(--afa-space-40px) var(--afa-space-6) 112px; } /* // token-ok(spacing-literal): 112px used under 10 times, no exact token (GEN-2609-107) */
        @media (min-width: 640px) { .afa-event-detail-container { padding: var(--afa-space-40px) var(--afa-space-32px) 112px; } } /* // token-ok(spacing-literal): 112px used under 10 times, no exact token (GEN-2609-107) */
        .afa-event-hero-grid { display: grid; grid-template-columns: 1fr; gap: var(--afa-space-32px); }
        @media (min-width: 1024px) { .afa-event-hero-grid { grid-template-columns: minmax(0, 0.9fr) 1.1fr; gap: var(--afa-space-48px); } }
        .afa-event-hero-poster { position: relative; width: 100%; aspect-ratio: 3 / 4; overflow: hidden; border-radius: var(--afa-radius-xs); }
        @media (min-width: 1024px) { .afa-event-hero-poster-wrap { position: sticky; top: 32px; } }
        @media (max-width: 479px) { .afa-event-price-row { flex-direction: column; align-items: flex-start !important; gap: var(--afa-space-1) !important; } }
        .afa-event-meta-grid { display: grid; grid-template-columns: 1fr; column-gap: var(--afa-space-40px); }
        @media (min-width: 640px) { .afa-event-meta-grid { grid-template-columns: 1fr 1fr; } }
        @media (min-width: 1024px) { .afa-event-meta-grid { grid-template-columns: repeat(4, 1fr); } }
        .afa-event-lineup-row { display: flex; align-items: center; gap: var(--afa-space-4); padding: var(--afa-space-4) 0; border-top: 1px solid var(--afa-tint-10); }
        .afa-event-prize-grid { display: grid; grid-template-columns: 1fr; gap: var(--afa-space-4); }
        @media (min-width: 640px) { .afa-event-prize-grid { grid-template-columns: repeat(3, 1fr); } }
        .afa-event-facility-grid { display: grid; grid-template-columns: 1fr; column-gap: var(--afa-space-40px); }
        @media (min-width: 640px) { .afa-event-facility-grid { grid-template-columns: 1fr 1fr; } }
        @media (min-width: 1024px) { .afa-event-facility-grid { grid-template-columns: repeat(3, 1fr); } }
        .afa-book-btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--afa-space-2); width: 100%; background: var(--afa-fill-solid); color: var(--afa-on-fill-solid); padding: var(--afa-space-14px); border-radius: var(--afa-radius-xs); border: none; font-size: var(--afa-text-body); font-weight: 600; cursor: pointer; transition: filter 0.2s ease; }
        .afa-book-btn:hover { filter: brightness(1.08); }
        /* GEN-2609-011 - reserves room below 1024px (this file's existing
           lg breakpoint) so the fixed sticky CTA bar never permanently
           covers the last section's content. Declared after the two
           rules above so it wins the padding-bottom cascade at any width
           under 1024px, including the 640px-and-up range. */
        @media (max-width: 1023px) { .afa-event-detail-container { padding-bottom: 132px; } } /* // token-ok(spacing-literal): 132px used under 10 times, no exact token (GEN-2609-107) */
      `}</style>
      <SiteNav backHref="/events" backLabel={tr.nav.backToEvents} />

      <div className="afa-event-detail-container">
        {/* HERO: poster + title/meta/booking */}
        <div className="afa-event-hero-grid">
          <div className="afa-event-hero-poster-wrap">
            <div className="afa-event-hero-poster">
              <EventPoster posterImage={event.posterImage ?? null} title={event.title} type={event.type} typeLabel={typeLabel} />
            </div>
          </div>

          <div>
            <EventTypeBadge type={event.type} typeLabel={typeLabel} size={16} />
            <h1 style={{ marginTop: "var(--afa-space-4)", fontFamily: "var(--font-display)", fontSize: "clamp(32px, 5vw, 52px)", fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1.05, color: "var(--afa-text-primary)" }}>
              {event.title}
            </h1>
            <p style={{ marginTop: "var(--afa-space-4)", maxWidth: "560px", fontSize: "var(--afa-text-body-lg)", lineHeight: 1.7, color: "var(--afa-text-secondary)" }}>{event.description}</p>
            {event.organiser && (
              <p style={{ marginTop: "var(--afa-space-3)", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-muted)" }}>
                {tr.eventDetailPage.organisedBy}{" "}
                <Link href={`/organisers/${event.organiser.id}`} style={{ color: "var(--afa-amber)", fontWeight: 600, textDecoration: "none" }}>
                  {event.organiser.orgName}
                </Link>
              </p>
            )}

            {/* when / where */}
            <div style={{ marginTop: "var(--afa-space-28px)", display: "flex", flexDirection: "column", gap: "var(--afa-space-3)", borderTop: "1px solid var(--afa-tint-10)", paddingTop: "var(--afa-space-5)", fontSize: "var(--afa-text-body)", color: "var(--afa-text-soft)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-3)" }}>
                <CalendarIcon style={{ width: "18px", height: "18px", flexShrink: 0, color: "var(--afa-amber)" }} />
                <span>{formatDate(event.date, 'longWithYear', locale)}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-3)" }}>
                <ClockIcon style={{ width: "18px", height: "18px", flexShrink: 0, color: "var(--afa-amber)" }} />
                <span>{formatEventTimeRange(event.startTime, event.endTime)}</span>
              </div>
              {event.venue && (
                <div style={{ display: "flex", alignItems: "flex-start", gap: "var(--afa-space-3)" }}>
                  <PinIcon style={{ width: "18px", height: "18px", marginTop: "var(--afa-space-2px)", flexShrink: 0, color: "var(--afa-amber)" }} />
                  <span>
                    <span style={{ color: "var(--afa-text-primary)" }}>{event.venue.name}</span>
                    <br />
                    <span style={{ color: "var(--afa-text-secondary)" }}>{formatVenueAddress(event.venue)}</span>
                  </span>
                </div>
              )}
            </div>

            {/* Booking - GEN-2609-004: simplified to a price/availability
                summary + a CTA that pushes to /events/[id]/seats, which
                now owns the actual interactive seat/tier picker + fee
                slider + Book button (see that route's own
                SeatSelectionClientPage.tsx - this used to all live here,
                relocated wholesale, not rewritten). */}
            <div style={{ marginTop: "var(--afa-space-28px)", borderRadius: "var(--afa-radius-xs)", border: "1px solid var(--afa-tint-10)", background: "var(--afa-surface-raised)", padding: "var(--afa-space-5)" }}>
              {isPast ? (
                <div>
                  <div style={{ fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-lead)", color: "var(--afa-text-primary)" }}>{tr.eventDetailPage.eventEnded}</div>
                  <p style={{ marginTop: "var(--afa-space-2)", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-secondary)", lineHeight: 1.6 }}>{tr.eventDetailPage.browseUpcoming}</p>
                </div>
              ) : (
                <>
                  {/* BUG-2612-050 - under 480 px the spots row sits on its own
                      line under the price (it used to wrap mid-row, leaving a
                      stray "·" at a line start). */}
                  {!venuePaused && (<>
                  <div className="afa-event-price-row" data-afa-price-row style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "var(--afa-space-3)", marginBottom: "var(--afa-space-6px)" }}>
                    <span data-afa-price-headline style={{ fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-subheading)", color: "var(--afa-text-primary)" }}>
                      {priceLabel}
                    </span>
                    <span data-afa-spots-row style={{ whiteSpace: "nowrap" }}>
                      <SeatStateDot totalSeats={event.totalSeats} availableSeats={event.availableSeats} showCount />
                    </span>
                  </div>
                  {isPayAtEntry && (
                    <div data-afa-pay-organiser-line style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)", marginBottom: "var(--afa-space-6px)" }}>
                      {payAtEntry.subline}
                    </div>
                  )}
                  {closedPriceHint !== null && (
                    // 30 Nov 2026 - booking closed: still say what it costs.
                    <div data-afa-price-while-closed style={{ fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-body)", color: "var(--afa-text-primary)", marginBottom: "var(--afa-space-6px)" }}>
                      {tr.eventsPage.priceFrom.replace("{price}", closedPriceHint.toLocaleString("en-IN"))}
                    </div>
                  )}
                  <div style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-muted)", marginBottom: "var(--afa-space-4)" }}>
                    {tr.eventDetailPage.seatsAvailableSummary.replace("{available}", String(event.availableSeats)).replace("{total}", String(event.totalSeats)).replace("{max}", String(event.maxSeatsPerBooking))}
                  </div>
                  </>)}

                  {bookingPaused ? (
                    // S1a - paid bookings switched off: neutral state, no Pay/Book button.
                    <div data-afa-booking-opens-soon data-afa-tickets-soon={bookingSoon === "W3" ? "" : undefined} data-afa-venue-change={bookingSoon === "VENUE" ? "" : undefined} role="status" style={{ fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-body)", color: "var(--afa-text-secondary)", textAlign: "center", padding: "var(--afa-space-3)", border: "1px solid var(--afa-tint-10)", borderRadius: "var(--afa-radius-xs)" }}>
                      {bookingSoon === "VENUE" ? tr.eventDetailPage.venueChangePaused : bookingSoon === "W3" ? tr.launchWaves.ticketsSoon : tr.eventDetailPage.bookingOpensSoon}
                      {venuePaused && (
                        <div data-afa-venue-change-holders style={{ marginTop: "var(--afa-space-2)", fontSize: "var(--afa-text-small)", color: "var(--afa-text-primary)" }}>
                          {tr.eventDetailPage.venueChangeHolders}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <Link ref={setHeroCta} href={`/events/${event.id}/seats`} className="afa-book-btn" style={{ textDecoration: "none" }} data-afa-reserve-cta={isPayAtEntry ? "" : undefined} data-afa-hero-cta>
                        {isPayAtEntry ? tr.payAtEntry.reserveCta : tr.eventDetailPage.selectTicketsCta}
                      </Link>

                      <div data-afa-pay-at-entry-note={isPayAtEntry ? "" : undefined} style={{ marginTop: "var(--afa-space-3)", fontSize: "var(--afa-text-small)", color: "var(--afa-text-muted)", textAlign: "center" }}>
                        {isPayAtEntry ? tr.payAtEntry.noCollect : event.isFree ? tr.eventDetailPage.freeEntryFooter : tr.eventDetailPage.securePaymentFooter}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* THE FINE PRINT */}
        {(event.dresscode || event.vibe || event.ageLimit || event.termsChecklist?.length || (event.specialNotesStatus === 'APPROVED' && event.specialNotes)) && (
          <section style={{ marginTop: "var(--afa-space-64px)" }}>
            <SectionEyebrow>{tr.eventDetailPage.theFinePrint}</SectionEyebrow>
            <div className="afa-event-meta-grid" style={{ marginTop: "var(--afa-space-4)" }}>
              {event.dresscode && <MetaTile icon={DressCodeIcon} label={tr.eventDetailPage.dressCode} value={event.dresscode} />}
              {event.vibe && <MetaTile icon={VibeIcon} label={tr.eventDetailPage.vibeLabel} value={event.vibe} />}
              <MetaTile icon={SurpriseIcon} label={tr.eventDetailPage.surpriseAct} value={event.surpriseAct ? tr.eventDetailPage.yes : tr.eventDetailPage.no} />
              {event.ageLimit && <MetaTile icon={AgeIcon} label={tr.eventDetailPage.ageLimitLabel} value={event.ageLimit} />}
            </div>

            {/* FEAT-2608-045 - checklist items the organiser selected at
                creation, AFA's platform-wide refund/cancellation policy
                (linked, not duplicated), and the organiser's free-text
                special note ONLY once admin-approved - same principle as
                the Feedback table never exposing unreviewed content
                publicly. Real functionality beyond the export's mockup,
                folded into this section since it's the same "fine print"
                territory. */}
            {(event.termsChecklist && event.termsChecklist.length > 0) || (event.specialNotesStatus === 'APPROVED' && event.specialNotes) ? (
              <div style={{ marginTop: "var(--afa-space-2)" }}>
                {event.termsChecklist && event.termsChecklist.length > 0 && (
                  <ul style={{ margin: 0, padding: "var(--afa-space-4) 0 0", listStyle: "none", display: "flex", flexDirection: "column", gap: "var(--afa-space-2)" }}>
                    {EVENT_TERMS_CHECKLIST.filter((t) => event.termsChecklist!.includes(t.key)).map((t) => (
                      <li key={t.key} style={{ fontSize: "var(--afa-text-body)", color: "var(--afa-text-soft)", display: "flex", gap: "var(--afa-space-2)" }}>
                        <span style={{ color: "var(--afa-amber)" }}>·</span>
                        {tr.eventTermsChecklist[t.key as keyof typeof tr.eventTermsChecklist] || t.label}
                      </li>
                    ))}
                  </ul>
                )}
                {event.specialNotesStatus === 'APPROVED' && event.specialNotes && (
                  <div style={{ marginTop: "var(--afa-space-4)", borderRadius: "var(--afa-radius-xs)", border: "1px solid var(--afa-tint-10)", background: "var(--afa-surface-raised)", padding: "var(--afa-space-14px) var(--afa-space-4)" }}>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-caption)", textTransform: "uppercase", letterSpacing: "0.2em", color: "var(--afa-text-muted)", marginBottom: "var(--afa-space-6px)" }}>{tr.eventDetailPage.specialNoteLabel}</div>
                    <div style={{ fontSize: "var(--afa-text-body)", color: "var(--afa-text-soft)", lineHeight: 1.6 }}>{event.specialNotes}</div>
                  </div>
                )}
              </div>
            ) : null}
            <p style={{ fontSize: "var(--afa-text-ui)", color: "var(--afa-text-muted)", marginTop: "var(--afa-space-4)" }}>
              {tr.eventDetailPage.refundPolicyLinkText.split("{link}")[0]}
              <Link href={REFUND_POLICY_LINK} target="_blank" style={{ color: "var(--afa-amber)", fontWeight: 600 }}>{tr.eventDetailPage.refundPolicyLinkLabel}</Link>
              {tr.eventDetailPage.refundPolicyLinkText.split("{link}")[1]}
            </p>
          </section>
        )}

        {/* THE LINEUP */}
        <section style={{ marginTop: "var(--afa-space-64px)" }}>
          <SectionEyebrow>{tr.eventDetailPage.lineupHeading}</SectionEyebrow>
          {event.lineup.length === 0 ? (
            <p style={{ marginTop: "var(--afa-space-4)", fontSize: "var(--afa-text-body)", color: "var(--afa-text-muted)" }}>{tr.eventDetailPage.lineupNotConfirmed}</p>
          ) : (
            <div style={{ marginTop: "var(--afa-space-4)", borderTop: "1px solid var(--afa-tint-10)" }}>
              {/* Rule 3: one quiet line for the whole lineup, not one per row. */}
              {event.plusOnesRequired > 0 && Object.values(plusOneStatus).some((st) => st.audienceOnlyBlocked && !st.isPerforming) && (
                <p data-testid="plus-one-audience-only-line" style={{ marginTop: "var(--afa-space-3)", fontSize: "var(--afa-text-small)", color: "var(--afa-text-muted)" }}>
                  {tr.eventDetailPage.plusOneAudienceOnlyLine}
                </p>
              )}
              {event.lineup.map((p) => {
                const performerName = p.artist.user.displayName || p.artist.user.name
                return (
                  <div key={p.id} className="afa-event-lineup-row" style={{ flexWrap: "wrap" }}>
                    <div style={{ position: "relative", width: "48px", height: "48px", borderRadius: "50%", overflow: "hidden", flexShrink: 0, background: "var(--afa-surface-inverse)" }}>
                      {p.artist.user.avatar ? (
                        <img src={p.artist.user.avatar} alt={performerName} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "grayscale(1) contrast(1.25) brightness(0.9)" }} />
                      ) : (
                        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-display)", fontSize: "var(--afa-text-lead)", color: "var(--afa-amber)" }}>
                          {performerName.charAt(0).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                      <div style={{ fontSize: "var(--afa-text-body-lg)", color: "var(--afa-text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{performerName}</div>
                      <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", textTransform: "uppercase", letterSpacing: "0.14em", color: "var(--afa-text-muted)", marginTop: "var(--afa-space-2px)" }}>
                        {p.artist.genre.length > 0 ? p.artist.genre.join(", ") : tr.eventDetailPage.slotDuration.replace("{n}", String(p.slot)).replace("{duration}", String(p.duration))}
                      </div>

                      {event.plusOnesRequired > 0 && plusOneStatus[p.id] && (
                        <div style={{ marginTop: "var(--afa-space-2)" }}>
                          {plusOneStatus[p.id].alreadyConfirmed ? (
                            <span style={{ fontSize: "var(--afa-text-small)", fontWeight: 600, color: "var(--afa-amber)" }}>
                              {tr.eventDetailPage.plusOneConfirmedAs.replace("{name}", performerName.split(" ")[0])}
                            </span>
                          ) : plusOneStatus[p.id].supportingArtist && plusOneStatus[p.id].supportingArtist!.performanceId !== p.id ? (
                            <span data-testid="plus-one-already-supporting" style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-muted)" }}>
                              {tr.eventDetailPage.plusOneAlreadySupporting.replace("{name}", supportingName(plusOneStatus[p.id].supportingArtist!))}
                            </span>
                          ) : (plusOneStatus[p.id].isPerforming || plusOneStatus[p.id].audienceOnlyBlocked) && !plusOneStatus[p.id].fulfilled ? (
                            // Rule 2/3: a performer on this lineup (or any artist when the organiser
                            // asked for audience-only +1s) gets no button on any row, just the count.
                            <span data-testid="plus-one-count" style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-muted)" }}>
                              +1 · {plusOneStatus[p.id].confirmedCount}/{plusOneStatus[p.id].required}
                            </span>
                          ) : plusOneStatus[p.id].fulfilled ? (
                            <span style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-muted)" }}>
                              {tr.eventDetailPage.plusOneFullySupported.replace("{confirmed}", String(plusOneStatus[p.id].confirmedCount)).replace("{required}", String(plusOneStatus[p.id].required))}
                            </span>
                          ) : plusOneStatus[p.id].isOwnPerformance ? null : (
                            <Button
                              variant="outline-accent"
                              size="sm"
                              fullWidth={false}
                              data-testid="plus-one-button"
                              onClick={() => confirmPlusOne(p.id)}
                              disabled={plusOneBusy === p.id}
                            >
                              {plusOneBusy === p.id ? tr.eventDetailPage.plusOneConfirming : tr.eventDetailPage.plusOneIllBeThere.replace("{name}", performerName.split(" ")[0]).replace("{confirmed}", String(plusOneStatus[p.id].confirmedCount)).replace("{required}", String(plusOneStatus[p.id].required))}
                            </Button>
                          )}
                          {plusOneError?.performanceId === p.id && (
                            <div data-testid="plus-one-error" style={{ marginTop: "var(--afa-space-6px)", fontSize: "var(--afa-text-micro)", color: "var(--afa-error-bright)" }}>
                              {plusOneError.message}
                              {plusOneError.verifyHref && (
                                <>
                                  {" "}
                                  <Link href={plusOneError.verifyHref} style={{ fontWeight: 700, color: "var(--afa-fill-solid)", textDecoration: "underline" }}>{tr.addPhone.verifyNowAction}</Link>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Existing reviews */}
                      {(p.reviews.length > 0 || submittedReviews[p.id]) && (
                        <div style={{ marginTop: "var(--afa-space-10px)", display: "flex", flexDirection: "column", gap: "var(--afa-space-6px)" }}>
                          {submittedReviews[p.id] && !p.reviews.find((r) => r.id === submittedReviews[p.id].id) && (
                            <div style={{ fontSize: "var(--afa-text-ui)", color: "var(--afa-text-soft)" }}>
                              {submittedReviews[p.id].rating}/5 <span style={{ opacity: 0.6 }}>— {tr.eventDetailPage.reviewYouSuffix}</span>
                              {submittedReviews[p.id].comment && <span style={{ opacity: 0.7 }}> · {submittedReviews[p.id].comment}</span>}
                            </div>
                          )}
                          {p.reviews.slice(0, 3).map((r) => (
                            <div key={r.id}>
                              <div style={{ fontSize: "var(--afa-text-ui)", color: "var(--afa-text-soft)" }}>
                                {r.rating}/5 <span style={{ opacity: 0.6 }}>— {r.user.displayName || r.user.name}</span>
                                {r.comment && <span style={{ opacity: 0.7 }}> · {r.comment}</span>}
                              </div>
                              {r.reply && (
                                <div style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)", marginTop: "3px", marginLeft: "var(--afa-space-4)", paddingLeft: "var(--afa-space-10px)", borderLeft: "2px solid var(--afa-amber-border)" }}>{/* token-ok(spacing-literal): 3px odd value, no exact token (GEN-2609-107) */}
                                  <strong>{r.reply.author.displayName || r.reply.author.name}</strong> {tr.eventDetailPage.repliedLabel} {r.reply.text}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Rate this performer — only shown to viewers the server has
                          confirmed have a checked-in booking for this event
                          (canReview, computed in the parent server component). */}
                      {canReview && !submittedReviews[p.id] && !p.reviews.some((r) => r.user.name === (session?.user as any)?.name) && (
                        <div style={{ marginTop: "var(--afa-space-10px)", paddingTop: "var(--afa-space-10px)", borderTop: "1px solid var(--afa-tint-08)" }}>
                          <div style={{ display: "flex", gap: "var(--afa-space-1)", marginBottom: "var(--afa-space-2)", alignItems: "center" }}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Button
                                key={n}
                                // bare-reason: numbered 1-5 rating circle whose fill opacity is the draft rating value; no variant models a per-value rating scale
                                variant="bare"
                                onClick={() => setReviewDrafts((prev) => ({ ...prev, [p.id]: { rating: n, comment: prev[p.id]?.comment || "" } }))}
                                style={{ width: "20px", height: "20px", borderRadius: "50%", border: "1px solid var(--afa-amber)", fontSize: "var(--afa-text-caption)", padding: 0, color: "var(--afa-amber)", opacity: (reviewDrafts[p.id]?.rating || 0) >= n ? 1 : 0.3 }}
                              >
                                {n}
                              </Button>
                            ))}
                            {reviewDrafts[p.id]?.rating > 0 && (
                              <Button
                                variant="solid"
                                size="sm"
                                fullWidth={false}
                                onClick={() => submitReview(p.id)}
                                disabled={reviewSubmitting === p.id}
                                style={{ marginLeft: "var(--afa-space-2)" }}
                              >
                                {reviewSubmitting === p.id ? tr.eventDetailPage.ratingSubmitting : tr.eventDetailPage.ratePrompt}
                              </Button>
                            )}
                          </div>
                          {reviewDrafts[p.id]?.rating > 0 && (
                            <input
                              type="text"
                              placeholder={tr.eventDetailPage.commentPlaceholder}
                              value={reviewDrafts[p.id]?.comment || ""}
                              onChange={(e) => setReviewDrafts((prev) => ({ ...prev, [p.id]: { rating: prev[p.id]?.rating || 0, comment: e.target.value } }))}
                              style={{ width: "100%", padding: "var(--afa-space-6px) var(--afa-space-10px)", borderRadius: "var(--afa-radius-xs)", border: "1px solid var(--afa-border-resting)", background: "transparent", color: "var(--afa-text-primary)", fontSize: "var(--afa-text-ui)", boxSizing: "border-box" }}
                            />
                          )}
                          {reviewError && <p style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-error-bright)", marginTop: "var(--afa-space-6px)" }}>{reviewError}</p>}
                        </div>
                      )}
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      {p.hypeScore != null && (
                        <>
                          <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-caption)", textTransform: "uppercase", letterSpacing: "0.2em", color: "var(--afa-text-muted)" }}>
                            {tr.eventDetailPage.hypeLabel}
                          </div>
                          <div style={{ marginTop: "var(--afa-space-1)" }}>
                            <HypeStat value={p.hypeScore} />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* COMPETITION SHOW - prizes, celebrities, panelists, voting.
            Only rendered when the real data has this flag set. */}
        {event.isCompetitionShow && (
          <section style={{ marginTop: "var(--afa-space-64px)" }}>
            <SectionEyebrow>{tr.eventDetailPage.competitionShow}</SectionEyebrow>

            {(event.competitionPrizeFirst || event.competitionPrizeSecond || event.competitionPrizeThird) && (
              <div className="afa-event-prize-grid" style={{ marginTop: "var(--afa-space-4)" }}>
                {[
                  { rank: tr.eventDetailPage.firstPrize, value: event.competitionPrizeFirst, top: true },
                  { rank: tr.eventDetailPage.secondPrize, value: event.competitionPrizeSecond, top: false },
                  { rank: tr.eventDetailPage.thirdPrize, value: event.competitionPrizeThird, top: false },
                ].filter((p) => p.value).map((p) => (
                  <div key={p.rank} style={{ display: "flex", flexDirection: "column", gap: "var(--afa-space-3)", borderRadius: "var(--afa-radius-xs)", border: "1px solid var(--afa-tint-10)", background: "var(--afa-surface-raised)", padding: "var(--afa-space-5)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-2)" }}>
                      <TrophyIcon style={{ width: "20px", height: "20px", color: p.top ? "var(--afa-amber)" : "var(--afa-text-muted)" }} />
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", textTransform: "uppercase", letterSpacing: "0.2em", color: "var(--afa-text-muted)" }}>{p.rank}</span>
                    </div>
                    <p style={{ fontSize: "var(--afa-text-body)", lineHeight: 1.6, color: "var(--afa-text-soft)", margin: 0 }}>{p.value}</p>
                  </div>
                ))}
              </div>
            )}

            {event.celebrities && event.celebrities.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "var(--afa-space-10px)", marginTop: "var(--afa-space-5)" }}>
                {event.celebrities.map((c) => (
                  <div key={c.id} style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-14px)", borderRadius: "var(--afa-radius-xs)", border: "1px solid var(--afa-tint-10)", background: "var(--afa-surface-raised)", padding: "var(--afa-space-14px) var(--afa-space-4)" }}>
                    <div style={{ width: "48px", height: "48px", borderRadius: "50%", overflow: "hidden", flexShrink: 0, background: "var(--afa-surface-inverse)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {c.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.photoUrl} alt={c.name} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "grayscale(1) contrast(1.25) brightness(0.9)" }} />
                      ) : (
                        <TrophyIcon style={{ width: "20px", height: "20px", color: "var(--afa-amber)" }} />
                      )}
                    </div>
                    <div>
                      <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-caption)", textTransform: "uppercase", letterSpacing: "0.2em", color: "var(--afa-text-muted)" }}>{tr.eventDetailPage.celebrityAttending}</div>
                      <div style={{ fontSize: "var(--afa-text-body-lg)", color: "var(--afa-text-primary)", marginTop: "var(--afa-space-2px)" }}>{c.name}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {event.panelists && event.panelists.length > 0 && (
              <div style={{ marginTop: "var(--afa-space-5)" }}>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-caption)", textTransform: "uppercase", letterSpacing: "0.2em", color: "var(--afa-text-muted)", marginBottom: "var(--afa-space-10px)" }}>{tr.eventDetailPage.panelists}</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "var(--afa-space-3)" }}>
                  {event.panelists.map((p) => (
                    <div key={p.id} style={{ display: "flex", gap: "var(--afa-space-3)", borderRadius: "var(--afa-radius-xs)", border: "1px solid var(--afa-tint-10)", background: "var(--afa-surface-raised)", padding: "var(--afa-space-14px)" }}>
                      <div style={{ width: "40px", height: "40px", borderRadius: "var(--afa-radius-xs)", overflow: "hidden", flexShrink: 0, background: "var(--afa-surface-inverse)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {p.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.photoUrl} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "grayscale(1) contrast(1.25) brightness(0.9)" }} />
                        ) : (
                          <PinIcon style={{ width: "16px", height: "16px", color: "var(--afa-amber)" }} />
                        )}
                      </div>
                      <div>
                        <div style={{ fontSize: "var(--afa-text-body)", color: "var(--afa-text-primary)" }}>{p.name}</div>
                        {p.bio && <div style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)", marginTop: "var(--afa-space-2px)" }}>{p.bio}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ marginTop: "var(--afa-space-6)" }}>
              <AudienceChoiceVoting eventId={event.id} isCompetitionShow={event.isCompetitionShow} />
            </div>
          </section>
        )}

        {/* VENUE FACILITIES */}
        {event.venue && event.venue.facilities.length > 0 && (
          <section style={{ marginTop: "var(--afa-space-64px)" }}>
            <SectionEyebrow>{tr.eventDetailPage.venueDetailsHeading}</SectionEyebrow>
            <div className="afa-event-facility-grid" style={{ marginTop: "var(--afa-space-4)" }}>
              {event.venue.facilities.map((f) => (
                <div key={f} style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-3)", borderTop: "1px solid var(--afa-tint-10)", padding: "var(--afa-space-4) 0" }}>
                  <FacilityIcon label={f} style={{ width: "18px", height: "18px", flexShrink: 0, color: "var(--afa-amber)" }} />
                  <span style={{ fontSize: "var(--afa-text-body)", color: "var(--afa-text-soft)" }}>{f}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* GEN-2609-011 - mobile-only sticky bottom price/CTA bar, per the
          Figma v2 reconciliation decision (build the bar, skip the
          mock's tap-to-expand accordion - every section above stays
          always-expanded exactly as it was). Routes to the same
          /events/[id]/seats booking flow as the hero CTA above - no
          separate handler to duplicate, just another link to it. Hidden
          for isPast (nothing to book) since the hero box already shows
          the "event ended" state and this bar would have no action to
          offer. */}
      {!isPast && (
        <div
          className="lg:hidden fixed bottom-0 left-0 right-0 flex items-center justify-between"
          data-afa-sticky-cta
          data-afa-sticky-cta-hidden={heroCtaInView ? "" : undefined}
          style={{
            // BUG-2609-076 part 4: hidden while the in-page button is on screen.
            display: heroCtaInView ? "none" : undefined,
            zIndex: 30,
            gap: "var(--afa-space-4)",
            background: "var(--afa-scrim-strong)",
            backdropFilter: "blur(12px)",
            borderTop: "1px solid var(--afa-tint-08)",
            padding: "var(--afa-space-3) var(--afa-space-5)",
            paddingBottom: "calc(var(--afa-space-3) + env(safe-area-inset-bottom))",
          }}
        >
          {!venuePaused && <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-caption)", textTransform: "uppercase", letterSpacing: "0.2em", color: "var(--afa-text-muted)" }}>
              {typeLabel}
            </div>
            <div style={{ fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-title)", color: "var(--afa-text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {priceLabel}
            </div>
          </div>}
          {bookingPaused ? (
            // B9-5 - venue lost: the message alone, wrapping (it squeezed the title to "C..").
            <span data-afa-booking-opens-soon data-afa-tickets-soon={bookingSoon === "W3" ? "" : undefined} data-afa-venue-change={bookingSoon === "VENUE" ? "" : undefined} style={venuePaused ? { fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)", flex: "1 1 auto", minWidth: 0, whiteSpace: "normal", textAlign: "center" } : { fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)", flexShrink: 0 }}>
              {bookingSoon === "VENUE" ? tr.eventDetailPage.venueChangePaused : bookingSoon === "W3" ? tr.launchWaves.ticketsSoon : tr.eventDetailPage.bookingOpensSoon}
            </span>
          ) : (
            <Link href={`/events/${event.id}/seats`} className="afa-book-btn" style={{ width: "auto", padding: "var(--afa-space-3) var(--afa-space-6)", textDecoration: "none", flexShrink: 0 }}>
              {isPayAtEntry ? tr.payAtEntry.reserveCta : tr.eventDetailPage.selectTicketsCta}
            </Link>
          )}
        </div>
      )}

      <AuthPromptSheet
        open={reviewAuthTarget !== null}
        onClose={() => setReviewAuthTarget(null)}
        title={tr.eventDetailPage.signInToReview}
        onSuccess={() => {
          const target = reviewAuthTarget
          setReviewAuthTarget(null)
          if (target) submitReview(target)
        }}
      />

      <AuthPromptSheet
        open={plusOneAuthTarget !== null}
        onClose={() => setPlusOneAuthTarget(null)}
        title={tr.eventDetailPage.signInToConfirmPlusOne}
        onSuccess={() => {
          const target = plusOneAuthTarget
          setPlusOneAuthTarget(null)
          if (target) confirmPlusOne(target)
        }}
      />
    </main>
  )
}
