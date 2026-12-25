// GEN-2612-009 - FAQ / help page content model. Copy: docs/copy/faq-v1.md
// (APPROVED by Hitesh 22 Dec 2026, "build as drafted"). English only for
// now; translated bodies land in later commits.
//
// Fact checks resolved 22 Dec (CC, GEN-2612-009) - copy adjusted only where
// the code disagreed with the draft:
//   - seats: maxSeatsPerBooking defaults to 4 but organisers set 1-10
//     (api/events/route.ts), so "usually ... organiser sets the limit".
//   - gigs live under "Find gigs" (/dashboard/artist/events), not Events.
//   - +1: comp seat is capped/conflict-checked (plus-one.ts), so not "always".
//   - organiser / venue-owner apply has no phone check (api/*/apply), so the
//     "You need a mobile number" sentence is dropped.
//   - commission: performerSlot/ticketCommissionRate are read only by
//     /api/platform-settings and nothing charges or shows them; "0%" stays.
//   - venue payment deadline: owner-set since GEN-2612-023 (Venue.paymentDeadline,
//     paymentExpiresAt in venue-direct-pay.ts) and shown before the request is
//     sent; the answer already says the owner sets it.
//
// Inline markup kept deliberately tiny so the copy stays readable here:
//   **bold**         -> <strong>
//   [label](/path)   -> internal link
// An answer is a list of blocks: a paragraph string, or { steps } for a
// numbered list.

export type FaqBlock = string | { steps: string[] }
export type FaqItem = { id: string; q: string; a: FaqBlock[] }
export type FaqSection = { id: FaqSectionId; title: string; items: FaqItem[]; body?: FaqBlock[] }

export const FAQ_SECTION_IDS = ['alerts', 'booking', 'artists', 'organisers', 'login', 'contact'] as const
export type FaqSectionId = (typeof FAQ_SECTION_IDS)[number]

export const FAQ_SECTIONS: FaqSection[] = [
  {
    id: 'alerts',
    title: 'Alerts & the app',
    items: [
      {
        id: 'alerts-android',
        q: 'How do I get alerts on Android?',
        a: [
          'Open aforaudience.com in Chrome → tap **Install** (or ⋮ → Add to Home screen) → open AforAudience from the new icon → tap **Allow** when asked about notifications.',
        ],
      },
      {
        id: 'alerts-iphone',
        q: 'How do I get alerts on iPhone?',
        a: [
          'iPhone only sends website alerts from an installed app (iOS 16.4 or newer).',
          {
            steps: [
              'Open aforaudience.com in **Safari**.',
              'Tap **Share** (square with arrow) → **Add to Home Screen** → **Add**.',
              'Open AforAudience **from the new icon** on your home screen.',
              'Sign in and tap **Allow** when asked about notifications.',
            ],
          },
        ],
      },
      {
        id: 'alerts-late',
        q: 'Alerts arrive late or not at all.',
        a: [
          'Some phones (OnePlus, Xiaomi, Redmi, Realme, Oppo, Vivo) pause apps to save battery. Go to Settings → Apps → Chrome → Battery → **Unrestricted**, and check that notifications for AforAudience are allowed. Alerts work per phone: allow them on each device you use.',
        ],
      },
    ],
  },
  {
    id: 'booking',
    title: 'Booking & tickets',
    items: [
      {
        id: 'booking-how',
        q: 'How do I book a show?',
        a: ['Open the event → choose seats → **Reserve**. You can usually book up to 4 seats at a time (the organiser sets the limit for each show).'],
      },
      {
        id: 'booking-pay-at-entry',
        q: 'What does "Pay at entry" mean?',
        a: [
          'Your seat is reserved on AforAudience; you pay the organiser at the venue in cash or UPI. AforAudience does not collect this money.',
        ],
      },
      {
        id: 'booking-online',
        q: 'Can I pay online?',
        a: ['Online payment is coming soon. For now, shows are free or pay at entry.'],
      },
      {
        id: 'booking-ticket',
        q: 'Where is my ticket?',
        a: [
          'In **Tickets** (bottom bar) and in your email. Show the QR code at the entrance — it is scanned at check-in.',
        ],
      },
      {
        id: 'booking-cancel',
        q: 'How do I cancel?',
        a: [
          "Open the booking in **Tickets** → Cancel. One rule for every show: cancel 7 days or more before the show and a ticket paid online is refunded; later, it is not. The AforAudience fee is not refunded when you cancel. For free or pay-at-entry bookings you haven't paid anything. Full policy: [Refund & Cancellation policy](/refund-policy).",
        ],
      },
      // B4 part 2 (23 Dec 2026, Hitesh) - date, time, city or venue changed.
      {
        id: 'booking-event-changed',
        q: 'What if the date, time, city or venue changes?',
        a: [
          // Batch 4 D item 2 (25 Dec 2026): the plain section-2 text (was "moves by 30 minutes or more").
          "**If the show is cancelled,** you get everything back, including the AforAudience fee.",
          "**If the date, venue or city changes, or the show starts more than 45 minutes later,** you choose: keep your booking, or cancel and get everything back. You can cancel until 24 hours before the new start. If the change comes in the last 48 hours, you can cancel until the show starts. If you do nothing, your booking stays. This is the same for artists in the lineup. Your ticket card in **Tickets** shows both choices and the last time to cancel.",
        ],
      },
    ],
  },
  {
    id: 'artists',
    title: 'For artists',
    items: [
      {
        id: 'artists-perform',
        q: 'How do I perform at a show?',
        a: [
          'Apply as an Artist from your Profile. Once approved, open **Find gigs** and apply to a show. The organiser approves you, and you appear in the lineup.',
        ],
      },
      {
        id: 'artists-fee-types',
        q: 'What do Free, Paid and Buy-in mean?',
        a: [
          '**Free / Exposure** — no fee either way. **Paid** — the organiser pays you. **Buy-in** — you pay the organiser to perform. The amount is shown before you apply. Payments are made directly between you and the organiser.',
        ],
      },
      {
        id: 'artists-commission',
        q: 'Does AforAudience take a commission?',
        a: ['No. Artists pay **0% commission**.'],
      },
      {
        id: 'artists-plus-one',
        q: 'What is a "+1" / supporter?',
        a: [
          "Some shows ask each artist to bring a set number of audience members who book a seat to support them. An artist's own +1 gets in free.",
        ],
      },
    ],
  },
  {
    id: 'organisers',
    title: 'For organisers & venue owners',
    items: [
      {
        id: 'organisers-apply',
        q: 'How do I become an organiser or venue owner?',
        a: [
          "Go to Profile → apply as Organiser or Venue Owner. Our team reviews every application and you'll get an alert when it's done.",
        ],
      },
      {
        id: 'organisers-venue-payments',
        q: 'How do venue payments work?',
        a: [
          'The organiser pays the venue owner **directly** — by UPI or cash. If paying by UPI, enter the transaction ID (UTR) so the owner can check it in their bank app. The owner confirms once the money arrives, and the booking is confirmed. AforAudience does not hold any money.',
        ],
      },
      {
        id: 'organisers-deadline',
        q: 'Who decides the payment deadline and cancellation rules?',
        a: [
          "The payment deadline: whoever receives the money. For venue bookings, the venue's payment deadline is shown on the request once it is accepted. Cancellations follow one rule for everyone: the one who paid gets a full refund when cancelling 7 days or more before the show, none later; if the one who was paid cancels, the refund is always full. Details are on the Refund & Cancellation policy page.",
        ],
      },
    ],
  },
  {
    id: 'login',
    title: 'Login help',
    items: [
      {
        id: 'login-how',
        q: 'How can I sign in?',
        a: [
          'With Google, with your email and password, or with your username / login code. Your login code is shown on your Profile.',
        ],
      },
      {
        id: 'login-forgot',
        q: 'I forgot my password.',
        a: ['On the sign-in page tap **Forgot password** and follow the email.'],
      },
      {
        id: 'login-sms',
        q: "I'm not getting the SMS code.",
        a: ['Wait a minute and tap Resend. Check the number is correct (+91, 10 digits).'],
      },
    ],
  },
  {
    id: 'contact',
    title: 'Still need help?',
    // No question here in the copy: a plain paragraph, not an accordion.
    body: ['Tap the **chat** button at the bottom right, or visit our [Contact](/contact) page.'],
    items: [],
  },
]

export type FaqInline = { kind: 'text' | 'bold'; text: string } | { kind: 'link'; text: string; href: string }

// Splits one paragraph into text / bold / link runs. Links must be internal
// (start with "/"); anything else stays as plain text so the copy can never
// point off-site by accident.
export function parseFaqInline(s: string): FaqInline[] {
  const out: FaqInline[] = []
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((\/[^)\s]*)\)/g
  let last = 0
  for (const m of s.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) out.push({ kind: 'text', text: s.slice(last, i) })
    if (m[1] !== undefined) out.push({ kind: 'bold', text: m[1] })
    else out.push({ kind: 'link', text: m[2], href: m[3] })
    last = i + m[0].length
  }
  if (last < s.length) out.push({ kind: 'text', text: s.slice(last) })
  return out
}

// "#alerts" / "alerts" / "#alerts-iphone" -> the section to open. Unknown or
// empty hashes open nothing.
export function sectionForHash(hash: string | null | undefined): FaqSectionId | null {
  const h = (hash ?? '').replace(/^#/, '').trim().toLowerCase()
  if (!h) return null
  for (const sec of FAQ_SECTIONS) {
    if (sec.id === h || sec.items.some((it) => it.id === h)) return sec.id
  }
  return null
}

// Entry-point deep links named in the copy doc, so the links and the
// anchors can't drift.
export const FAQ_LINKS = {
  alerts: '/help/#alerts',
  login: '/help/#login',
  booking: '/help/#booking',
  organisers: '/help/#organisers',
} as const
