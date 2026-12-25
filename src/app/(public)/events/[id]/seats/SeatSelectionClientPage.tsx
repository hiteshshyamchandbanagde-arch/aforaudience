"use client"
import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useSession, getSession } from "next-auth/react"
import SiteNav from "@/components/SiteNav"
import AuthPromptSheet from "@/components/AuthPromptSheet"
import ContributionMoment from "@/components/ContributionMoment"
import Button from "@/components/ui/Button"
import Input from "@/components/ui/Input"
import SeatPicker from "@/components/SeatPicker"
import { colorForZone } from "@/components/SeatLayoutPreview"
import { SeatStateDot } from "@/components/EventCard"
import { TicketIcon } from "@/components/icons/EventIcons"
import { useLocale } from "@/lib/i18n/translate"
import { useConfirm } from "@/components/ConfirmDialog"
import { useFlag } from "@/lib/use-flags"
import { FAQ_LINKS } from "@/lib/faq-content"
import { waveErrorMessage } from "@/lib/launch-waves-ui"
import { dueAtEntryAmount } from "@/lib/pay-at-entry"
import { bookedLate, doorReleaseAt, istClock } from "@/lib/door-release"
import { istInstant } from '@/lib/event-instant'

// GEN-2609-004 (Mobile Redesign Phase 2) - the interactive booking panel
// (seat/tier picker, fee slider, Book button), relocated out of
// EventDetailClientPage.tsx into its own route. This is a relocation, not
// a rewrite - every piece of state/logic below is unchanged from that
// file, just no longer sharing a component with the review/lineup/
// plus-one sections that stayed on EventDetail. See that file's own
// history/comments for why each piece works the way it does; only
// genuinely new here is the page-level wrapper (SiteNav back-link,
// container) and the isPast/reservedMessage full-page states, which used
// to be one branch inside EventDetail's larger render and are now this
// page's only render paths.

interface TicketTier {
  id: string
  sectionName: string
  price: number
  totalSeats: number
}

interface EventData {
  id: string
  title: string
  date: string
  startTime: string
  endTime: string
  isFree: boolean
  ticketPrice: number | null
  // D1 - FREE | PAY_AT_ENTRY | ONLINE
  paymentMode?: string
  // Batch 3 item 2 - 0, or 15 after the organiser's "Wait 15 more minutes".
  doorReleaseExtraMin?: number | null
  totalSeats: number
  availableSeats: number
  maxSeatsPerBooking: number
  // BUG-2612-010 - per-person cap: seats this viewer already holds for the
  // show (incl. a +1 pledge) and how many more they may add.
  seatsHeldByMe?: number
  remainingForMe?: number
  // R2 / GEN-2612-014 - flat AforAudience fee (₹, per booking) when paid
  // into the organiser's connected Razorpay account; null = old fee picker.
  oauthFeeRupees?: number | null
  venue: { name: string; address: string; city: string; seatingMode?: 'GENERAL_ADMISSION' | 'NUMBERED' } | null
  ticketTiers: TicketTier[]
}

// Same instant-comparison convention used everywhere else this check
// happens (EventDetailClientPage.tsx, events/page.tsx, POST /api/bookings).
// FIX-1 (24 Dec 2026): read in India time, whatever the device's zone.
function isPastEvent(e: { date: string; startTime: string }): boolean {
  return istInstant(e.date, e.startTime, '00:00').getTime() <= Date.now()
}

// BUG-2609-045 (button consolidation, phase 1) - byte-identical 26x26
// quantity-stepper button, previously duplicated across every ticket
// tier row, the General Admission fallback, and the free-event row.
function SeatStepperButton({ onClick, glyph }: { onClick: () => void; glyph: '−' | '+' }) {
  return (
    <Button variant="icon" onClick={onClick} style={{ width: "26px", height: "26px", padding: 0, borderRadius: "var(--afa-radius-xs)", border: "1px solid var(--afa-tint-20)", color: "var(--afa-text-primary)" }}>{glyph}</Button>
  )
}

export default function SeatSelectionClientPage({ event }: { event: EventData | null }) {
  const { t: tr } = useLocale()
  const confirm = useConfirm()
  const faqOn = useFlag("faq")
  const router = useRouter()
  const { data: session, status } = useSession()

  const [selectedSeats, setSelectedSeats] = useState<Record<string, number>>({})
  const isNumbered = event?.venue?.seatingMode === 'NUMBERED'
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([])
  const [numberedAmount, setNumberedAmount] = useState(0)
  const [showAuthSheet, setShowAuthSheet] = useState(false)
  const [reserving, setReserving] = useState(false)
  const [reservedMessage, setReservedMessage] = useState("")
  const [bookingError, setBookingError] = useState("")
  const [contributionMoment, setContributionMoment] = useState<{
    seatSummary: string
    venueLabel: string
    // GEN-2612-016 - seats, not bookings.
    seatCount: number
    seatsBooked: number
    isFirstBooking: boolean
    seatsLeft: number | null
    eventId: string
    bookingId: string
    eventTitle: string
    dueAtEntry: number | null
    deliveredAt: string | null
  } | null>(null)

  // Audience-adjustable booking fee (28 Jul) - unchanged from EventDetail,
  // see that file's own comment for the full rationale.
  const [defaultBookingFee, setDefaultBookingFee] = useState<number | null>(null)
  const [feeInput, setFeeInput] = useState<number>(0)
  const [minBookingFee, setMinBookingFee] = useState<number>(0)
  const [maxBookingFee, setMaxBookingFee] = useState<number>(500)
  useEffect(() => {
    fetch("/api/platform-settings/audience-fee")
      .then((res) => res.json())
      .then((data) => {
        setDefaultBookingFee(data.audienceBookingFeeRupees)
        setFeeInput(data.audienceBookingFeeRupees)
        setMinBookingFee(data.minAudienceBookingFeeRupees)
        setMaxBookingFee(data.maxAudienceBookingFeeRupees)
      })
      .catch(() => {
        setDefaultBookingFee(0)
        setFeeInput(0)
      })
  }, [])

  // Same Router Cache staleness fix as EventDetailClientPage.tsx (live-
  // caught 28 Jul) - the seat/ticket availability shown here is exactly
  // what that bug affected, so this page needs the same guard.
  useEffect(() => {
    router.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const totalSelected = isNumbered ? selectedSeatIds.length : Object.values(selectedSeats).reduce((sum, q) => sum + q, 0)
  const totalAmount = isNumbered
    ? numberedAmount
    : event
    ? event.ticketTiers.length > 0
      ? event.ticketTiers.reduce((sum, t) => sum + (selectedSeats[t.sectionName] || 0) * t.price, 0)
      : (selectedSeats['General'] || 0) * (event.ticketPrice || 0)
    : 0

  // BUG-2612-010 - max selectable = what this person may still add.
  const myMax = event?.remainingForMe ?? (event?.maxSeatsPerBooking || 4)
  const updateSeat = (section: string, delta: number, max: number) => {
    setBookingError("")
    setSelectedSeats((prev) => {
      const current = prev[section] || 0
      const next = Math.max(0, Math.min(current + delta, max, myMax))
      const otherTotal = totalSelected - current
      if (otherTotal + next > myMax) return prev
      return { ...prev, [section]: next }
    })
  }

  const reserveSeats = async () => {
    if (!event) return
    // B3 A3 (23 Dec) - an accepted guest buying their own ticket is asked
    // first; on payment confirmed the guest seat goes back to the host
    // (src/lib/guest-seat.server.ts onBookingConfirmedGuests).
    try {
      const r = await fetch("/api/companions/mine?status=ACCEPTED")
      if (r.ok) {
        const { tags } = await r.json()
        const g = (tags ?? []).find((t: { booking?: { event?: { id?: string } } }) => t.booking?.event?.id === event.id)
        if (g) {
          const host = g.taggedBy?.displayName || g.taggedBy?.name || ""
          const ok = await confirm({
            title: tr.ticketsPage.buyWhileGuestTemplate.split("{host}").join(host),
            confirmLabel: tr.ticketsPage.buyOwnTicketButton,
            destructive: false,
          })
          if (!ok) return
        }
      }
    } catch {}
    setReserving(true)
    setBookingError("")
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isNumbered
            ? { eventId: event.id, seatIds: selectedSeatIds, bookingFeeOverride: feeInput }
            : { eventId: event.id, seats: selectedSeats, bookingFeeOverride: feeInput }
        ),
      })
      const data = await res.json()
      if (!res.ok) {
        if (data.reason === "PHONE_NOT_VERIFIED") {
          router.push(`/verify-phone?next=${encodeURIComponent(`/events/${event.id}/seats`)}`)
          return
        }
        // S1b-b2 - a stale page while W3 is closed gets the friendly line, not the raw 403.
        throw new Error(waveErrorMessage(data, tr.launchWaves, tr.eventDetailPage.reserveFailed))
      }

      // Two possible responses:
      //   - payment is attached -> Razorpay was configured; go to checkout
      //   - no payment (message only) -> this env doesn't have Razorpay
      //     yet, so show the "reserved, we'll email you" state right here.
      if (data.payment && data.booking) {
        router.push(`/checkout/${data.booking.id}`)
        return
      }
      // GEN-2612-022 - UPI direct: seats held, pay the organiser by UPI.
      if (data.upi && data.booking) {
        router.push(`/tickets/upi/${data.booking.id}`)
        return
      }

      // No payment step (free event, or Razorpay not configured in this
      // env) - booking is already CONFIRMED. Show the contribution
      // moment instead of the plain inline message, same screen the
      // paid path's checkout page shows post-payment (see
      // ContributionMoment.tsx). Reuses GET /api/bookings/[id] - the
      // same endpoint the checkout page already calls - rather than a
      // new one, since it already has everything this screen needs.
      setReservedMessage(data.message)
      if (data.booking?.id) {
        try {
          const detailRes = await fetch(`/api/bookings/${data.booking.id}`)
          const detail = await detailRes.json()
          if (detailRes.ok) {
            const b = detail.booking
            const seatSummary = b.numberedSeats.length > 0
              ? b.numberedSeats.length === 1
                ? `SEAT ${b.numberedSeats[0].row}${b.numberedSeats[0].number} · ROW ${b.numberedSeats[0].row}`
                : `SEATS ${b.numberedSeats.map((s: { row: string; number: string }) => `${s.row}${s.number}`).join(', ')}`
              : `${totalSelected} SEAT${totalSelected === 1 ? '' : 'S'}`
            setContributionMoment({
              seatSummary,
              venueLabel: b.event.venue ? `${b.event.venue.name}, ${b.event.venue.city}` : b.event.title,
              seatCount: b.seatCount ?? totalSelected,
              seatsBooked: b.event.seatsBooked ?? totalSelected,
              isFirstBooking: !!b.isFirstBooking,
              seatsLeft: b.event.seatsLeft ?? null,
              eventId: b.event.id,
              bookingId: b.id,
              eventTitle: b.event.title,
              dueAtEntry: dueAtEntryAmount(b.paymentMethod, b.totalAmount),
              deliveredAt: b.deliveredAt ?? null,
            })
          }
        } catch {
          // Booking already succeeded either way - the plain
          // reservedMessage set above still shows, just without the
          // richer contribution-moment screen.
        }
      }
    } catch (err: any) {
      setBookingError(err.message)
    } finally {
      setReserving(false)
    }
  }

  const handleBookClick = async () => {
    if (totalSelected === 0) {
      setBookingError(tr.eventDetailPage.selectSeatFirst)
      return
    }
    if (!event) return
    if (isPastEvent(event)) {
      setBookingError(tr.eventDetailPage.eventAlreadyHappened)
      return
    }
    if (status === "loading") {
      return
    }
    if (status !== "authenticated") {
      // BUG-2608-055 - see EventDetailClientPage.tsx's own comment for why
      // this asks the server directly rather than trusting the client
      // hook's possibly-stale "unauthenticated" reading right after login.
      const freshSession = await getSession()
      if (freshSession?.user) {
        // Genuinely already signed in.
      } else {
        setShowAuthSheet(true)
        return
      }
    }
    reserveSeats()
  }

  if (!event) {
    return (
      <main style={{ minHeight: "100vh", background: "var(--afa-surface-page)", fontFamily: "var(--font-sans)" }}>
        <SiteNav backHref="/events" backLabel={tr.nav.backToEvents} />
        <div style={{ maxWidth: "560px", margin: "0 auto", padding: "var(--afa-space-48px) var(--afa-space-6)", color: "var(--afa-text-primary)" }}>{tr.eventDetailPage.notFound}</div>
      </main>
    )
  }

  const isPast = isPastEvent(event)

  return (
    <>
      <SiteNav backHref={`/events/${event.id}`} backLabel={tr.checkoutPage.backToEventLabel} />
      <main style={{ minHeight: "100vh", background: "var(--afa-surface-page)", maxWidth: "560px", margin: "0 auto", padding: "var(--afa-space-32px) var(--afa-space-5) var(--afa-space-64px)", fontFamily: "var(--font-sans)", color: "var(--afa-text-primary)" }}>
        <div style={{ marginBottom: "var(--afa-space-2)", fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.22em", color: "var(--afa-amber)" }}>
          {tr.eventDetailPage.selectTicketsCta}
        </div>
        <h1 style={{ fontFamily: "var(--font-display)", fontSize: "var(--afa-text-heading)", fontWeight: 700, color: "var(--afa-text-primary)", marginBottom: "var(--afa-space-1)" }}>
          {event.title}
        </h1>
        {event.venue && (
          <p style={{ fontSize: "var(--afa-text-ui)", color: "var(--afa-text-secondary)", marginBottom: "var(--afa-space-6)" }}>
            {event.venue.name}, {event.venue.city}
          </p>
        )}

        <div style={{ borderRadius: "var(--afa-radius-xs)", border: "1px solid var(--afa-tint-10)", background: "var(--afa-surface-raised)", padding: "var(--afa-space-5)" }}>
          {contributionMoment ? null : isPast ? (
            <div>
              <div style={{ fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-lead)", color: "var(--afa-text-primary)" }}>{tr.eventDetailPage.eventEnded}</div>
              <p style={{ marginTop: "var(--afa-space-2)", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-secondary)", lineHeight: 1.6 }}>{tr.eventDetailPage.browseUpcoming}</p>
            </div>
          ) : reservedMessage ? (
            <div>
              <div style={{ fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-lead)", color: "var(--afa-text-primary)" }}>{tr.eventDetailPage.seatsReserved}</div>
              <p style={{ marginTop: "var(--afa-space-2)", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-secondary)", lineHeight: 1.6 }}>{reservedMessage}</p>
            </div>
          ) : (
            <>
              <div className="afa-seat-heading" data-afa-seat-heading style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "var(--afa-space-3)", marginBottom: "var(--afa-space-6px)" }}>
                <span data-afa-seat-title style={{ fontFamily: "var(--font-ui)", fontSize: "var(--afa-text-subheading)", color: "var(--afa-text-primary)" }}>
                  {event.isFree ? tr.eventDetailPage.freeEntry : event.ticketTiers.length > 0 ? (isNumbered ? tr.eventDetailPage.chooseSeats : tr.eventDetailPage.chooseSection) : event.ticketPrice ? `₹${event.ticketPrice} / ${tr.eventDetailPage.seatSingular}` : tr.eventDetailPage.priceTBD}
                </span>
                <SeatStateDot totalSeats={event.totalSeats} availableSeats={event.availableSeats} showCount />
              </div>
              <div style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-muted)", marginBottom: "var(--afa-space-4)" }}>
                {tr.eventDetailPage.seatsAvailableSummary.replace("{available}", String(event.availableSeats)).replace("{total}", String(event.totalSeats)).replace("{max}", String(event.maxSeatsPerBooking))}
              </div>
              {(event.seatsHeldByMe ?? 0) > 0 && (
                <div data-testid="seats-you-hold" style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-primary)", marginTop: "calc(-1 * var(--afa-space-3))", marginBottom: "var(--afa-space-4)" }}>
                  {tr.eventDetailPage.seatsYouHold.replace("{n}", String(event.seatsHeldByMe)).replace("{m}", String(myMax))}
                </div>
              )}

              {!event.isFree && isNumbered && (
                <div style={{ marginBottom: 'var(--afa-space-4)' }}>
                  <SeatPicker
                    eventId={event.id}
                    maxSeatsPerBooking={myMax}
                    selected={selectedSeatIds}
                    onChange={(ids, amount) => {
                      setBookingError("")
                      setSelectedSeatIds(ids)
                      setNumberedAmount(amount)
                    }}
                  />
                </div>
              )}

              {/* BUG-2609-081 - one action row: the quantity steppers (when there is
                  no seat map), the price summary (seat count, booking fee, Total),
                  the Reserve button and the payment note, so the chat button
                  clears all of it. With only the summary marked, the lifted
                  button landed on the "+" stepper at 360. */}
              <div data-afa-action-row>
                {!event.isFree && !isNumbered && (
                  <div style={{ marginBottom: "var(--afa-space-4)" }}>
                    {event.ticketTiers.length > 0 ? (
                      event.ticketTiers.map((t) => (
                        <div key={t.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "var(--afa-space-10px) 0", borderBottom: "1px solid var(--afa-tint-08)" }}>
                          <div>
                            <div style={{ fontSize: "var(--afa-text-ui)", fontWeight: 600, color: "var(--afa-text-primary)" }}>{t.sectionName}</div>
                            <div style={{ fontSize: "var(--afa-text-micro)", color: "var(--afa-text-muted)" }}>₹{t.price}</div>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-2)" }}>
                            <SeatStepperButton onClick={() => updateSeat(t.sectionName, -1, t.totalSeats)} glyph="−" />
                            <span style={{ minWidth: "14px", textAlign: "center", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-primary)" }}>{selectedSeats[t.sectionName] || 0}</span>
                            <SeatStepperButton onClick={() => updateSeat(t.sectionName, 1, t.totalSeats)} glyph="+" />
                          </div>
                        </div>
                      ))
                    ) : (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "var(--afa-space-10px) 0" }}>
                        <div style={{ fontSize: "var(--afa-text-ui)", fontWeight: 600, color: "var(--afa-text-primary)" }}>{tr.eventDetailPage.generalAdmission}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-2)" }}>
                          <SeatStepperButton onClick={() => updateSeat('General', -1, event.totalSeats)} glyph="−" />
                          <span style={{ minWidth: "14px", textAlign: "center", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-primary)" }}>{selectedSeats['General'] || 0}</span>
                          <SeatStepperButton onClick={() => updateSeat('General', 1, event.totalSeats)} glyph="+" />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {event.isFree && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "var(--afa-space-10px) 0", marginBottom: "var(--afa-space-2)" }}>
                    <div style={{ fontSize: "var(--afa-text-ui)", fontWeight: 600, color: "var(--afa-text-primary)" }}>{tr.eventDetailPage.seatsLabel}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-2)" }}>
                      <SeatStepperButton onClick={() => updateSeat('General', -1, event.totalSeats)} glyph="−" />
                      <span style={{ minWidth: "14px", textAlign: "center", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-primary)" }}>{selectedSeats['General'] || 0}</span>
                      <SeatStepperButton onClick={() => updateSeat('General', 1, event.totalSeats)} glyph="+" />
                    </div>
                  </div>
                )}

                {/* GEN-2609-010 - price-tier legend, additive/display-only:
                    reconciliation with Figma v2's SeatMap.tsx found the
                    NUMBERED path already gets an equivalent color legend for
                    free (SeatPicker.tsx renders one above its own canvas,
                    using this same colorForZone helper). The actual gap was
                    here - the flat tier list had no color coding at all.
                    Only shown for >1 tier; a single price isn't a "legend". */}
                {!event.isFree && !isNumbered && event.ticketTiers.length > 1 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--afa-space-2)", marginBottom: "var(--afa-space-4)" }}>
                    {event.ticketTiers.map((t) => (
                      <span key={t.id} style={{ display: "inline-flex", alignItems: "center", fontSize: "var(--afa-text-micro)", color: "var(--afa-text-primary)", background: "var(--afa-tint-08)", padding: "var(--afa-space-1) var(--afa-space-10px)", borderRadius: "var(--afa-radius-pill)" }}>
                        <span style={{ display: "inline-block", width: "8px", height: "8px", borderRadius: "50%", background: colorForZone(t.sectionName, event.ticketTiers.map((tier) => tier.sectionName)), marginRight: "var(--afa-space-6px)" }} />
                        {t.sectionName} · ₹{t.price}
                      </span>
                    ))}
                  </div>
                )}

                {bookingError && (
                  <div style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-error-bright)", marginBottom: "var(--afa-space-3)" }}>{bookingError}</div>
                )}

                {totalAmount > 0 ? (
                  <div style={{ marginBottom: "var(--afa-space-4)", paddingTop: "var(--afa-space-3)", borderTop: "1px solid var(--afa-tint-10)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--afa-space-10px)" }}>
                      <span style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)" }}>{totalSelected} {totalSelected === 1 ? tr.eventDetailPage.seatSingular : tr.eventDetailPage.seatPlural}</span>
                      <span style={{ fontSize: "var(--afa-text-body)", color: "var(--afa-text-primary)" }}>₹{totalAmount.toLocaleString("en-IN")}</span>
                    </div>
                    {/* D1 - pay at entry: no booking fee (AFA collects nothing). */}
                    {event.oauthFeeRupees != null && (
                    <div data-testid="oauth-fee-line" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "var(--afa-space-10px)", gap: "var(--afa-space-3)" }}>
                      <div>
                        <div style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)" }}>{tr.razorpayPay.feeLabel}</div>
                        <div style={{ fontSize: "var(--afa-text-caption)", color: "var(--afa-text-muted)", maxWidth: "200px" }}>{tr.razorpayPay.feeHint}</div>
                      </div>
                      <span style={{ fontSize: "var(--afa-text-body)", color: "var(--afa-text-primary)", flexShrink: 0 }}>₹{event.oauthFeeRupees.toLocaleString("en-IN")}</span>
                    </div>
                    )}
                    {event.oauthFeeRupees == null && event.paymentMode !== "PAY_AT_ENTRY" && event.paymentMode !== "UPI_DIRECT" && (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "var(--afa-space-10px)", gap: "var(--afa-space-3)" }}>
                      <div>
                        <div style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)" }}>{tr.eventDetailPage.bookingFeeLabel}</div>
                        <div style={{ fontSize: "var(--afa-text-caption)", color: "var(--afa-text-muted)", maxWidth: "160px" }}>{tr.eventDetailPage.bookingFeeHint}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-1)", flexShrink: 0 }}>
                        <span style={{ fontSize: "var(--afa-text-body)", color: "var(--afa-text-primary)" }}>₹</span>
                        <Input
                          variant="compact"
                          type="number"
                          min={minBookingFee}
                          max={maxBookingFee}
                          step={1}
                          value={feeInput}
                          disabled={defaultBookingFee === null}
                          onChange={(e) => {
                            const n = Number(e.target.value)
                            if (!Number.isFinite(n)) return
                            setFeeInput(Math.max(minBookingFee, Math.min(Math.round(n), maxBookingFee)))
                          }}
                          style={{ width: "64px", textAlign: "right" }}
                        />
                      </div>
                    </div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "var(--afa-space-10px)", borderTop: "1px solid var(--afa-tint-10)" }}>
                      <span style={{ fontSize: "var(--afa-text-ui)", fontWeight: 600, color: "var(--afa-text-primary)" }}>{tr.eventDetailPage.totalLabel}</span>
                      <span style={{ fontSize: "var(--afa-text-lead)", fontWeight: 700, color: "var(--afa-text-primary)" }}>₹{(event.paymentMode === "PAY_AT_ENTRY" || event.paymentMode === "UPI_DIRECT" ? totalAmount : totalAmount + (event.oauthFeeRupees ?? feeInput)).toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--afa-space-4)", paddingTop: "var(--afa-space-3)", borderTop: "1px solid var(--afa-tint-10)" }}>
                    <span style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)" }}>{totalSelected} {totalSelected === 1 ? tr.eventDetailPage.seatSingular : tr.eventDetailPage.seatPlural}</span>
                    {/* "Free" only for a free event; a paid one with nothing chosen yet has no amount to show. */}
                    <span style={{ fontSize: "var(--afa-text-lead)", fontWeight: 700, color: "var(--afa-text-primary)" }}>{event.isFree ? tr.eventDetailPage.freeAmount : "—"}</span>
                  </div>
                )}

                <Button variant="primary" onClick={handleBookClick} disabled={reserving || status === "loading"}>
                  <TicketIcon style={{ width: "18px", height: "18px" }} />
                  {reserving ? tr.eventDetailPage.reserving : status === "loading" ? tr.eventDetailPage.loadingButton : event.isFree ? tr.eventDetailPage.confirmFreeBooking : event.paymentMode === "PAY_AT_ENTRY" ? tr.payAtEntry.reserveCta : event.paymentMode === "UPI_DIRECT" ? tr.audienceUpi.payNow : tr.eventDetailPage.continueToCheckout}
                </Button>

                <div style={{ marginTop: "var(--afa-space-3)", fontSize: "var(--afa-text-small)", color: "var(--afa-text-muted)", textAlign: "center" }}>
                  {event.isFree ? tr.eventDetailPage.freeEntryFooter : event.paymentMode === "PAY_AT_ENTRY" ? tr.payAtEntry.noCollect : event.paymentMode === "UPI_DIRECT" ? tr.audienceUpi.noCollect : tr.eventDetailPage.securePaymentFooter}
                </div>
                {/* Batch 3 item 2 - pay at the door: the exact time unpaid seats are released (India time). */}
                {!event.isFree && event.paymentMode === "PAY_AT_ENTRY" && (
                  <p data-afa-door-release-note style={{ marginTop: "var(--afa-space-2)", fontSize: "var(--afa-text-small)", fontWeight: 600, color: "var(--afa-text-primary)", textAlign: "center" }}>
                    {(bookedLate(event, new Date()) ? tr.payAtEntry.doorReleaseLateNote : tr.payAtEntry.doorReleaseNote).replace("{time}", istClock(doorReleaseAt(event, new Date())))}
                  </p>
                )}
                {/* GEN-2612-009 - "Cancellation & payment rules" -> /help#booking (flag FAQ). */}
                {faqOn && (
                  <div style={{ marginTop: "var(--afa-space-2)", textAlign: "center" }}>
                    <a href={FAQ_LINKS.booking} data-testid="booking-faq-link" style={{ fontSize: "var(--afa-text-small)", color: "var(--afa-text-secondary)" }}>
                      {tr.helpAndAlerts.cancellationRules}
                    </a>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </main>

      <AuthPromptSheet
        open={showAuthSheet}
        onClose={() => setShowAuthSheet(false)}
        title={tr.eventDetailPage.signInToReserve}
        subtitle={`${totalSelected} ${totalSelected === 1 ? tr.eventDetailPage.seatSingular : tr.eventDetailPage.seatPlural}${totalAmount > 0 ? ` · ₹${(totalAmount + (event.oauthFeeRupees ?? feeInput)).toLocaleString("en-IN")}` : ""}`}
        onSuccess={() => {
          setShowAuthSheet(false)
          reserveSeats()
        }}
      />

      {contributionMoment && (
        <ContributionMoment
          seatSummary={contributionMoment.seatSummary}
          venueLabel={contributionMoment.venueLabel}
          seatCount={contributionMoment.seatCount}
          seatsBooked={contributionMoment.seatsBooked}
          isFirstBooking={contributionMoment.isFirstBooking}
          seatsLeft={contributionMoment.seatsLeft}
          eventId={contributionMoment.eventId}
          bookingId={contributionMoment.bookingId}
          eventTitle={contributionMoment.eventTitle}
          dueAtEntry={contributionMoment.dueAtEntry}
          deliveredAt={contributionMoment.deliveredAt}
          onClose={() => router.push("/events")}
          onViewTicket={() => router.push("/tickets")}
        />
      )}
    </>
  )
}
