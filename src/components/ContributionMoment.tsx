'use client'

import { useRef, useState } from 'react'
import { tagSkipLabel } from '@/lib/tag-skip-label'
import { dueAtEntryLine } from '@/lib/pay-at-entry'
import Button from '@/components/ui/Button'
import { useModalSheet } from '@/lib/use-modal-sheet'
import { useLocale } from '@/lib/i18n/translate'
import { goingCopy } from '@/lib/contribution-line'
import { shareLink } from '@/lib/share-link'
import CompanionTagger from '@/components/CompanionTagger'
import { ticketEmailNoteKey } from '@/lib/ticket-delivery-state'

// The "contribution moment" - shown right after a user's seats are
// confirmed (free/no-payment booking, or a paid booking's payment
// success), replacing the old plain "booking confirmed" text with the
// audit's Strategic Call #1 (docs/afa-uiux-design-audit.md, Section 11):
// own the moment someone would screenshot and send a friend - the
// decision to go, not the payment. Deliberately payment-agnostic copy
// throughout (no "Booking confirmed" / receipt framing) per that brief.
//
// Mobile/desktop split is deliberate (task brief, not a bug): mobile
// reuses this codebase's existing .afa-sheet-mount/.afa-backdrop-mount
// mount animations (defined in globals.css, already used by
// MobileEventFilterSheet.tsx) full-bleed; desktop is a centered modal
// over the same 60%-black backdrop convention, sized as a card rather
// than a full-bleed sheet. Both variants render the same inner content -
// only the outer chrome differs, gated by the app's existing 1023px
// breakpoint (see HomeHeader.tsx's identical @media convention).
//
// Type sizes/spacing below follow docs/afa-design-tokens-reference.md
// Section 8's proposed scale (11/12/13/14/16/24px type, 4/8/12/16/20/24px
// spacing) wherever a value cleanly maps to it. Two values don't and are
// called out inline rather than silently forced onto that scale: the
// headline and seal count are both display-sized "moment" typography,
// which Section 8.1 explicitly carves out as its own separate, not-yet-
// specified gap (hero/display headings) - 32px/900 here matches the
// checkout page's own pre-existing "You're in" celebratory headline
// (checkout/[bookingId]/page.tsx) rather than inventing a new one.

type ContributionMomentProps = {
  seatSummary: string
  venueLabel: string
  // GEN-2612-016 - seats, not bookings: this booking's seats, the
  // event's live total, first booking or not, and what is left (null =
  // no capacity set -> the "left" line is omitted).
  seatCount: number
  seatsBooked: number
  isFirstBooking: boolean
  seatsLeft: number | null
  // For the Share button's link (/events/{eventId}).
  eventId: string
  // BUG-2612-029 - for the "Who's coming with you?" tag step (>= 2 seats).
  bookingId?: string
  eventTitle: string
  // QA walkthrough 30 Nov 2026 - pay-at-entry bookings: what is still due at
  // the door. Null / missing for free and online-paid bookings.
  dueAtEntry?: number | null
  // BUG-2612-028 - Booking.deliveredAt: "emailed" only when the ticket
  // email really went, else "we'll email it shortly".
  deliveredAt?: string | null
  onClose: () => void
  onViewTicket: () => void
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <Button variant="close" onClick={onClose} aria-label="Close">
      ×
    </Button>
  )
}

function ContributionBody({
  seatSummary,
  venueLabel,
  seatCount,
  seatsBooked,
  isFirstBooking,
  seatsLeft,
  eventId,
  bookingId,
  eventTitle,
  dueAtEntry,
  onClose,
}: Omit<ContributionMomentProps, 'onViewTicket'>) {
  const [tagSkipped, setTagSkipped] = useState(false)
  // B7 item 5 - "Skip for now" becomes "Done" once someone is tagged.
  const [taggedCount, setTaggedCount] = useState(0)
  const { t: tr } = useLocale()
  const copy = goingCopy(tr.checkoutPage, { seats: seatCount, totalSeatsBooked: seatsBooked, isFirstBooking, seatsLeft, eventTitle })
  const [shareNote, setShareNote] = useState<string | null>(null)
  async function onShare() {
    const url = `${window.location.origin}/events/${eventId}`
    const result = await shareLink({ url, title: eventTitle })
    setShareNote(result === 'copied' ? tr.checkoutPage.linkCopied : result === 'failed' ? url : null)
  }
  return (
    <>
      <div style={{ marginBottom: 'var(--afa-space-5)' }}>
        <CloseButton onClose={onClose} />
      </div>

      <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-micro)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.18em', color: 'var(--afa-amber)', marginBottom: 'var(--afa-space-2)' }}>
        CONFIRMED
      </div>
      <h1 data-afa-going-headline style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-page-title-lg)', fontWeight: 900, color: 'var(--afa-text-primary)', margin: 0, lineHeight: 1.05 }}>
        {copy.headline}
      </h1>
      <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-small)', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--afa-text-secondary)', marginTop: 'var(--afa-space-2)' }}>
        {seatSummary} · {venueLabel}
      </div>
      {dueAtEntry != null && dueAtEntry > 0 && (
        <div
          data-afa-due-at-entry
          style={{ marginTop: 'var(--afa-space-3)', padding: 'var(--afa-space-3)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-amber)', background: 'var(--afa-amber-tint)', fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-body)', lineHeight: 1.5, color: 'var(--afa-text-primary)' }}
        >
          {dueAtEntryLine(dueAtEntry)}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'center', margin: 'var(--afa-space-32px) 0' }}>
        <div style={{ position: 'relative', width: 140, height: 140, flexShrink: 0 }}>
          <div
            className="afa-seal-ring-mount"
            style={{
              position: 'absolute', inset: 0, borderRadius: '50%',
              border: '2px solid var(--afa-amber)',
            }}
          />
          <div
            className="afa-seal-stamp-mount"
            style={{
              width: 140, height: 140, borderRadius: '50%',
              // GEN-2609-118: orange is only for an action you tap; this count is
              // information, so an amber ring on an amber tint, light text on it.
              background: 'var(--afa-amber-tint)', border: '3px solid var(--afa-amber)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <span style={{ fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-page-title)', fontWeight: 800, color: 'var(--afa-text-primary)' }}>
              {seatCount}
            </span>
          </div>
        </div>
      </div>

      <div style={{ background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-xl)', padding: 'var(--afa-space-4)' }}>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-micro)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.14em', color: 'var(--afa-amber)', marginBottom: 'var(--afa-space-2)' }}>
          YOUR CONTRIBUTION
        </div>
        <p data-afa-contribution-line style={{ margin: 0, fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-body)', lineHeight: 1.6, color: 'var(--afa-text-primary)' }}>
          {copy.line}
          {copy.leftLine && <> <span data-afa-seats-left>{copy.leftLine}</span></>}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--afa-space-3)', marginTop: 'var(--afa-space-3)' }}>
          <Button variant="outline-neutral" size="sm" onClick={onShare} data-afa-going-share>
            {tr.checkoutPage.shareCta}
          </Button>
          {shareNote && (
            <span role="status" data-afa-share-note style={{ fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', wordBreak: 'break-all' }}>
              {shareNote}
            </span>
          )}
        </div>
      </div>

      {/* BUG-2612-029 - tagging was reachable only from online checkout.
          Any booking with 2+ seats (pay-at-entry, free) can tag up to
          seats - 1 AFA friends here; skippable, same consent flow. */}
      {bookingId && seatCount >= 2 && !tagSkipped && (
        <div data-afa-going-tag style={{ marginTop: 'var(--afa-space-4)' }}>
          <div style={{ fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-body-lg)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-2)' }}>
            {tr.checkoutPage.whosComingWithYou}
          </div>
          <CompanionTagger bookingId={bookingId} onTagsChange={(tags) => setTaggedCount(tags.filter((t) => t.status !== 'DECLINED').length)} />
          <Button variant="secondary-reveal" onClick={() => setTagSkipped(true)} data-afa-going-tag-skip>
            {tagSkipLabel(taggedCount, tr.checkoutPage)}
          </Button>
        </div>
      )}
    </>
  )
}

// BUG-2612-028 - "We've also emailed the ticket" only when it really
// went (deliveredAt set); otherwise "We'll email your ticket shortly -
// it's always in My Tickets". Both from tr.checkoutPage.
function EmailedTicketNote({ deliveredAt }: { deliveredAt?: string | null }) {
  const { t: tr } = useLocale()
  const key = ticketEmailNoteKey(deliveredAt)
  return (
    <p data-afa-ticket-email-note={key} style={{ margin: 'var(--afa-space-3) 0 0', fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-small)', lineHeight: 1.6, color: 'var(--afa-text-secondary)', textAlign: 'center' }}>
      {tr.checkoutPage[key]}
    </p>
  )
}

function ViewTicketButton({ onViewTicket }: { onViewTicket: () => void }) {
  return (
    <Button variant="primary" onClick={onViewTicket} style={{ flexShrink: 0 }}>
      View My Ticket
    </Button>
  )
}

export default function ContributionMoment(props: ContributionMomentProps) {
  // Two CSS-switched layouts; the hook skips whichever is display:none.
  const mobileRef = useRef<HTMLDivElement>(null)
  const desktopRef = useRef<HTMLDivElement>(null)
  useModalSheet(true, mobileRef, props.onClose)
  useModalSheet(true, desktopRef, props.onClose)
  return (
    <>
      <style>{`
        .cm-desktop { display: flex; }
        .cm-mobile { display: none; }
        @media (max-width: 1023px) {
          .cm-desktop { display: none; }
          .cm-mobile { display: flex; }
        }
        @keyframes cm-modal-in { from { opacity: 0; transform: scale(0.96); } to { opacity: 1; transform: scale(1); } }
        .cm-modal-mount { animation: cm-modal-in 0.2s ease-out; }
        @media (prefers-reduced-motion: reduce) {
          .cm-modal-mount { animation: none; }
        }
      `}</style>

      {/* Mobile - full-bleed sheet, reuses the app's existing sheet-mount
          animation. CTA pinned to the bottom of the viewport (marginTop:
          auto) rather than following straight on from the card, matching
          the mockup - a plain top-to-bottom stack left it floating with
          empty space beneath it instead of anchored like the reference. */}
      <div
        ref={mobileRef}
        className="cm-mobile afa-sheet-mount"
        style={{
          position: 'fixed', inset: 0, zIndex: 1000,
          background: 'var(--afa-surface-page)',
          flexDirection: 'column',
          padding: 'var(--afa-space-6) var(--afa-space-5) calc(var(--afa-space-6) + env(safe-area-inset-bottom))',
          overflowY: 'auto',
        }}
      >
        <ContributionBody {...props} />
        <div style={{ marginTop: 'auto', paddingTop: 'var(--afa-space-6)' }}>
          <ViewTicketButton onViewTicket={props.onViewTicket} />
          <EmailedTicketNote deliveredAt={props.deliveredAt} />
        </div>
      </div>

      {/* Desktop - centered modal over a dimmed backdrop, not full-page */}
      <div className="cm-desktop" style={{ position: 'fixed', inset: 0, zIndex: 1000, alignItems: 'center', justifyContent: 'center' }}>
        <Button
          variant="scrim"
          aria-label="Close"
          onClick={props.onClose}
          className="afa-backdrop-mount"
        >
          {null}
        </Button>
        <div
          ref={desktopRef}
          className="cm-modal-mount"
          style={{
            position: 'relative', width: '100%', maxWidth: 440, margin: '0 var(--afa-space-5)',
            background: 'var(--afa-surface-raised)', borderRadius: 'var(--afa-radius-2xl)',
            padding: 'var(--afa-space-6) var(--afa-space-6) var(--afa-space-28px)', boxShadow: '0 20px 60px var(--afa-shadow)',
          }}
        >
          <ContributionBody {...props} />
          <div style={{ marginTop: 'var(--afa-space-6)' }}>
            <ViewTicketButton onViewTicket={props.onViewTicket} />
            <EmailedTicketNote deliveredAt={props.deliveredAt} />
          </div>
        </div>
      </div>
    </>
  )
}
