// /refund-policy text (part B of the one 7-day refund rule, 25 Dec 2026).
// The owner found the old page vague ("as agreed between the parties"); this
// is the plain version, built from src/lib/refund-rule.ts so the days on the
// page are the days the app uses. Pure (no server imports): the page reads
// the flags and passes them in; scripts/refund-texts.test.ts checks the text.
//
// Payment types: never claim one that is off. `online` = Razorpay payments
// (FLAG_RAZORPAY_CONNECT or the paid-bookings switch), `audienceUpi` =
// FLAG_AUDIENCE_UPI (pay the organiser by UPI before the show).
import { REFUND_DUE_AFTER_DAYS, REFUND_FULL_MIN_DAYS } from './refund-rule'
import { LATE_CHANGE_WINDOW_MS, SCHEDULE_MOVE_MIN_MS, VENUE_MOVED_OFFER_CUTOFF_MS } from './venue-change-refund'

export const REFUND_POLICY_LAST_UPDATED = '25 December 2026'

export type RefundPolicyFlags = { online: boolean; audienceUpi: boolean }

const D = REFUND_FULL_MIN_DAYS
const MOVE_MIN = Math.round(SCHEDULE_MOVE_MIN_MS / 60_000)
const CUTOFF_H = Math.round(VENUE_MOVED_OFFER_CUTOFF_MS / 3_600_000)
const LATE_H = Math.round(LATE_CHANGE_WINDOW_MS / 3_600_000)

// The "In short" box (owner: ok, 25 Dec 2026): one short line per case, the
// case in bold, then the fee note under it in smaller text.
export type InShortLine = { lead: string; text: string }

export const IN_SHORT_LINES: InShortLine[] = [
  { lead: `You cancel ${D} days or more before the show:`, text: 'you get your money back.' },
  { lead: 'You cancel later:', text: 'no refund.' },
  { lead: 'The other side cancels:', text: 'you get everything back.' },
]

/** The fee note under the lines; only when tickets can be paid online (the fee exists only then). */
export function inShortFeeNote(f: RefundPolicyFlags): string | null {
  return f.online ? 'Tickets: if you cancel, the AforAudience fee is not refunded.' : null
}

/** The box as plain sentences (self-test, handoff). */
export function inShort(f: RefundPolicyFlags): string[] {
  const fee = inShortFeeNote(f)
  return [...IN_SHORT_LINES.map((l) => `${l.lead} ${l.text}`), ...(fee ? [fee] : [])]
}

export const IN_SHORT_NOTE = 'This is a summary. The sections below are the full policy.'

/** How money moves today: never names a payment type that is switched off. */
export function paymentsLine(f: RefundPolicyFlags): string {
  if (!f.online && !f.audienceUpi) {
    return 'AforAudience charges no fee and processes no payments. Every payment (tickets paid at the door, venue hire, artist fees and buy-ins) is made directly between the people involved, by cash, UPI or bank transfer.'
  }
  const parts: string[] = []
  if (f.online) {
    parts.push('Some payments can be made online. An online payment goes straight into the account of the person being paid (the organiser, venue owner or artist), never to AforAudience.')
  }
  if (f.audienceUpi) {
    parts.push('Some shows let you pay the organiser by UPI before the show.')
  }
  parts.push('Other payments are made directly between the people involved, by cash, UPI or bank transfer.')
  return parts.join(' ')
}

export function ticketLines(f: RefundPolicyFlags): string[] {
  return [
    'Free or pay at the door: nothing is paid in advance, so there is nothing to refund. Cancel in My Tickets to release the seats.',
    ...(f.online
      ? [
          `Paid online: cancel ${D} days or more before the show and the ticket price is refunded. Later, it is not.`,
          'The AforAudience fee is not refunded when you cancel.',
        ]
      : []),
    ...(f.audienceUpi
      ? [`Paid by UPI to the organiser: the same rule. Cancel ${D} days or more before the show and the organiser pays the ticket price back. Later, there is no refund.`]
      : []),
    "A ticket used at the door can't be cancelled.",
  ]
}

// Section 2 (batch 4 D item 2, 25 Dec 2026): plain words, "not for lawyers".
// The same text is in the FAQ, the terms and the chat assistant. The fee is
// named only when tickets can be paid online (the fee exists only then).
export type ShowChangePart = { lead: string; text: string }

export function showChangeParts(f: RefundPolicyFlags): ShowChangePart[] {
  return [
    {
      lead: 'If the show is cancelled,',
      text: f.online ? 'you get everything back, including the AforAudience fee.' : 'you get everything back.',
    },
    {
      lead: `If the date, venue or city changes, or the show starts more than ${MOVE_MIN} minutes later,`,
      text: `you choose: keep your booking, or cancel and get everything back. You can cancel until ${CUTOFF_H} hours before the new start. If the change comes in the last ${LATE_H} hours, you can cancel until the show starts. If you do nothing, your booking stays. This is the same for artists in the lineup.`,
    },
  ]
}

/** Section 2 as plain sentences (self-test, FAQ, chat assistant). */
export function showChangeLines(f: RefundPolicyFlags): string[] {
  return showChangeParts(f).map((p) => `${p.lead} ${p.text}`)
}

export type RefundTableRow = { who: string; when: string; refund: string }

export const REFUND_TABLE_HEAD: RefundTableRow = { who: 'Who cancels', when: 'When', refund: 'Refund' }

export const REFUND_TABLE: RefundTableRow[] = [
  { who: 'The one who paid', when: `${D} days or more before the show`, refund: 'Full refund' },
  { who: 'The one who paid', when: `Less than ${D} days before the show`, refund: 'No refund' },
  { who: 'The one who was paid', when: 'Any time', refund: 'Full refund' },
]

export const TABLE_NOTE = `Days are calendar days in India time. Exactly ${D} days before counts as full.`

export const BUY_IN_EXAMPLE = [
  'Example: an artist pays a ₹500 buy-in.',
  'Withdraws 10 days before: refunded.',
  'Withdraws 3 days before: not refunded.',
  'The organiser cancels: always refunded.',
]

export function whoPaysLines(f: RefundPolicyFlags): string[] {
  return [
    'AforAudience never holds the money. The person who received it pays it back.',
    `Cash or UPI: within ${REFUND_DUE_AFTER_DAYS} days of the cancellation.`,
    ...(f.online ? ['Online: started automatically, usually 5 to 7 working days.'] : []),
    'An artist fee is repaid directly by the artist.',
  ]
}

/** Every sentence on the page that states the rule (for the self-test and the handoff). */
export function refundPolicyText(f: RefundPolicyFlags): string[] {
  return [
    ...inShort(f),
    IN_SHORT_NOTE,
    paymentsLine(f),
    ...ticketLines(f),
    ...showChangeLines(f),
    ...[REFUND_TABLE_HEAD, ...REFUND_TABLE].flatMap((r) => [r.who, r.when, r.refund]),
    TABLE_NOTE,
    ...BUY_IN_EXAMPLE,
    ...whoPaysLines(f),
  ]
}
