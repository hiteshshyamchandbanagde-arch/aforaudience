// BUG-2612-021 / 024 / 025 / 026 (20 Dec 2026) - direct-pay honesty + naming.
// Regression shape: on origin/qa src/lib/direct-pay-honesty.ts does not exist,
// the venue Bookings page always says "Booking confirmed." on accept, pushes
// print a bare "₹7500", and the organiser Requests page says "No booking
// requests yet" above a direct-pay card - so this fails; on the branch it passes.
//
//   npx tsx scripts/direct-pay-honesty.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  venueAcceptToastKey,
  fillAwaitingPaymentToast,
  directPayLineKey,
  payNowHref,
  directPayCardId,
  showRequestsEmpty,
  venueDirectAcceptPush,
  venueDealDirectAcceptPush,
  venueDealConfirmedPush,
  counterOfferPush,
  directPayPaidMarkedPush,
  directPayConfirmedPush,
  directPayCancelledPush,
} from '../src/lib/direct-pay-honesty'
import { performanceCancelledPushBody } from '../src/lib/performance-direct-pay'
import { directPayCancelledOnlinePush, onlineCancelRefundLine, ticketsSoldLine } from '../src/lib/direct-pay-honesty'
import en from '../src/lib/i18n/dictionaries/en'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const read = (p: string) => readFileSync(p, 'utf8')

// ---- BUG-2612-021 ----
test('accept toast: only a really CONFIRMED booking says confirmed', () => {
  assert.equal(venueAcceptToastKey('CONFIRMED', false, { status: 'CONFIRMED' }), 'confirmedToast')
  assert.equal(venueAcceptToastKey('CONFIRMED', false, { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }), 'awaitingPaymentToast')
  // Unknown / missing response never claims a confirmation.
  assert.equal(venueAcceptToastKey('CONFIRMED', false, null), 'awaitingPaymentToast')
  assert.equal(venueAcceptToastKey('CONFIRMED', false, {}), 'awaitingPaymentToast')
  assert.equal(venueAcceptToastKey('CONFIRMED', true, { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }), 'cashAcceptedToast')
  assert.equal(venueAcceptToastKey('CANCELLED', false, { status: 'CANCELLED' }), 'rejectedToast')
})

test('awaiting-payment toast names the organiser and the ₹ amount', () => {
  assert.equal(
    fillAwaitingPaymentToast(en.venueDashboard.bookings.awaitingPaymentToast, 'Bandra Beats', 7500),
    'Accepted. Waiting for Bandra Beats to pay ₹7,500.'
  )
  assert.equal(en.venueDashboard.bookings.confirmedToast, 'Booking confirmed.')
})

test('organiser event page: direct-pay venue line', () => {
  assert.equal(directPayLineKey({ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }), 'venueAcceptedPay')
  assert.equal(directPayLineKey({ status: 'PENDING', directPayStatus: 'PAID_MARKED' }), 'paymentMarkedWaiting')
  assert.equal(directPayLineKey({ status: 'PENDING', directPayStatus: null }), null)
  assert.equal(directPayLineKey({ status: 'CONFIRMED', directPayStatus: 'CONFIRMED' }), null)
  assert.equal(directPayLineKey({ status: 'CANCELLED', directPayStatus: 'CANCELLED' }), null)
  assert.equal(directPayLineKey(null), null)
  const d = en.organiserDashboard.eventDetail
  assert.equal(d.venueAcceptedPay.replace('{amount}', '₹7,500'), 'Venue accepted — pay ₹7,500')
  assert.equal(d.paymentMarkedWaiting, 'Payment marked — waiting for the venue to confirm')
  assert.equal(payNowHref('abc'), '/dashboard/venue-requests/#booking-abc')
  assert.equal(directPayCardId('abc'), 'booking-abc')
})

test('pages use the helpers', () => {
  const bookings = read('src/app/dashboard/venue/bookings/page.tsx')
  assert.match(bookings, /venueAcceptToastKey\(/)
  assert.doesNotMatch(bookings, /cashOnly \? v\.cashAcceptedToast : v\.confirmedToast/)
  // Refetch when the tab comes back (Payment marked shows without F5).
  assert.match(bookings, /visibilitychange/)
  const event = read('src/app/dashboard/organiser/events/[id]/page.tsx')
  assert.match(event, /directPayLineKey\(/)
  assert.match(event, /payNowHref\(/)
  const card = read('src/components/dashboard/DirectPayBookings.tsx')
  assert.match(card, /id=\{directPayCardId\(b\.id\)\}/)
})

// ---- BUG-2612-024 ----
test('organiser page name: "Venue requests" / "VENUE BOOKINGS"', () => {
  assert.equal(en.dashboardChrome.venueRequests, 'Venue requests')
  assert.equal(en.organiserDashboard.venueRequests.eyebrow, 'Venue bookings')
  const shell = read('src/components/DashboardShell.tsx')
  assert.match(shell, /labelKey: 'venueRequests', icon: 'tag', href: '\/dashboard\/venue-requests', badgeKey: 'flexRequestsOrganiser'/)
  const tabs = read('src/components/mobile/MobileTabBar.tsx')
  assert.match(tabs, /href: '\/dashboard\/venue-requests', label: chrome\.venueRequests, Icon: roleIcon\('tag'\), badge: flexRequestsOrganiser/)
})

// ---- BUG-2612-025 ----
test('push copy prints ₹7,500, never a bare ₹7500', () => {
  const all = [
    venueDirectAcceptPush('Blue Room', 7500),
    venueDealDirectAcceptPush('Blue Room', 7500, true),
    venueDealDirectAcceptPush('Blue Room', 7500, false),
    venueDealConfirmedPush('Blue Room', 7500),
    counterOfferPush('Blue Room', 7500, 'ok?'),
    counterOfferPush('Blue Room', 7500, null),
    directPayPaidMarkedPush('Blue Room', 7500),
    directPayConfirmedPush('Blue Room', 7500),
    directPayCancelledPush('Blue Room', 7500, 'DUE', '3 Jan 2027'), // refund-7: was (…, 'DUE', 7)
  ]
  for (const p of all) {
    assert.match(p.body, /₹7,500/, p.body)
    assert.doesNotMatch(p.body, /₹7500/, p.body)
  }
  assert.equal(venueDirectAcceptPush('Blue Room', 125000).body.includes('₹1,25,000'), true)
  assert.match(performanceCancelledPushBody('Gig', 7500, 'DUE', '3 Jan 2027'), /₹7,500/) // refund-7: was (…, 'DUE', 7)
})

test('push routes build rupee copy through formatINR (no raw ₹${...})', () => {
  for (const f of [
    'src/app/api/venue-bookings/[id]/route.ts',
    'src/app/api/venue-booking-requests/[id]/route.ts',
    'src/app/api/venue-bookings/[id]/direct-pay/route.ts',
    'src/app/api/performances/[id]/direct-pay/route.ts',
    'src/lib/performance-direct-pay.ts',
  ]) {
    assert.doesNotMatch(read(f), /₹\$\{/, f)
  }
})

// ---- BUG-2612-026 ----
test('"No booking requests yet" only when there are no cards of any kind', () => {
  assert.equal(showRequestsEmpty(0, 0), true)
  assert.equal(showRequestsEmpty(0, 1), false)
  assert.equal(showRequestsEmpty(2, 0), false)
  const page = read('src/app/dashboard/venue-requests/page.tsx')
  assert.match(page, /showRequestsEmpty\(requests\.length, directPayCount\)/)
})

// Part C (23 Dec 2026) - owner cancel of an ONLINE-paid booking: refund from
// the owner's Razorpay account, never "AFA does not hold" / "refunds directly" / 15-day term.
test('online cancel: refund line names the organiser and the owner\'s Razorpay account', () => {
  assert.equal(onlineCancelRefundLine({ to: 'VENUE_OWNER', amount: 7000, organiserName: 'Mausami', venueName: 'Hall' }), '₹7,000 will be refunded to Mausami from your Razorpay account.')
  assert.match(onlineCancelRefundLine({ to: 'ORGANISER', amount: 7000, organiserName: 'Mausami', venueName: 'Hall' }), /refunded to you in full from Hall's Razorpay account/)
})

test('online cancel push: event title, tickets sold, no 15-day term or "does not hold"', () => {
  const p = directPayCancelledOnlinePush({ to: 'ORGANISER', venueName: 'Hall', amount: 7000, organiserName: 'M', eventTitle: 'Mausami ki Masti', ticketsSold: 4 })
  assert.match(p.title, /Mausami ki Masti/)
  assert.match(p.body, /4 tickets are already sold/)
  assert.doesNotMatch(p.body, /day term|does not hold|refunds directly/i)
  assert.doesNotMatch(directPayCancelledOnlinePush({ to: 'VENUE_OWNER', venueName: 'Hall', amount: 1, organiserName: 'M' }).body, /tickets/)
  assert.equal(ticketsSoldLine(0), '')
  assert.equal(ticketsSoldLine(1), '1 ticket is already sold for this event.')
})

console.log(`\n${passed} passed`)
