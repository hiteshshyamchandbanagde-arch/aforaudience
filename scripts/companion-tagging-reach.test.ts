// BUG-2612-029 - Companion Tagging was reachable only from
// /checkout/[bookingId] (online payment, "coming soon"), so QA had 0
// CompanionTag rows. The same UI (CompanionTagger) now also shows on the
// You're-going screen (2+ seats) and as "Tag friends" on My Tickets.
// Fails on origin/qa: companion-slots.ts / CompanionTagger.tsx do not exist.
//
//   npx tsx scripts/companion-tagging-reach.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { freeTagSlots, showTagFriends } from '../src/lib/companion-slots'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (f: string) => readFileSync(f, 'utf8')
const tag = (status: string) => ({ status })

test('slots = seats - 1 minus live tags (declined free a slot)', () => {
  assert.equal(freeTagSlots(1, []), 0)
  assert.equal(freeTagSlots(3, []), 2)
  assert.equal(freeTagSlots(3, [tag('PENDING')]), 1)
  assert.equal(freeTagSlots(3, [tag('PENDING'), tag('ACCEPTED')]), 0)
  assert.equal(freeTagSlots(3, [tag('DECLINED'), tag('ACCEPTED')]), 1)
  assert.equal(freeTagSlots(0, []), 0)
})

test('My Tickets "Tag friends": confirmed, upcoming, 2+ seats, a free slot', () => {
  const base = { status: 'CONFIRMED', seats: 3, tags: [], isPast: false }
  assert.equal(showTagFriends(base), true)
  assert.equal(showTagFriends({ ...base, seats: 1 }), false)
  assert.equal(showTagFriends({ ...base, isPast: true }), false)
  assert.equal(showTagFriends({ ...base, status: 'PENDING' }), false)
  assert.equal(showTagFriends({ ...base, status: 'CANCELLED' }), false)
  assert.equal(showTagFriends({ ...base, tags: [tag('PENDING'), tag('ACCEPTED')] }), false)
})

test('CompanionTagger keeps the checkout flow: consent first, same APIs', () => {
  const src = read('src/components/CompanionTagger.tsx')
  assert.match(src, /\/api\/bookings\/\$\{bookingId\}\/companions/)
  assert.match(src, /JSON\.stringify\(\{ consent: checked \}\)/)
  assert.match(src, /JSON\.stringify\(\{ addUserIds: \[u\.id\] \}\)/)
  assert.match(src, /\/api\/users\/search\?q=/)
  assert.match(src, /companionConsent && \(/, 'search only after consent')
})

test('checkout, You\'re going and My Tickets all use CompanionTagger', () => {
  assert.match(read('src/app/checkout/[bookingId]/page.tsx'), /<CompanionTagger bookingId=\{bookingId\} \/>/)
  const going = read('src/components/ContributionMoment.tsx')
  assert.match(going, /bookingId && seatCount >= 2 && !tagSkipped && \(/)
  // B7 item 5 - the tagger also reports its tags (onTagsChange) so Skip reads Done.
  assert.match(going, /<CompanionTagger bookingId=\{bookingId\} onTagsChange=\{/)
  assert.match(going, /data-afa-going-tag-skip/)
  const tickets = read('src/app/tickets/page.tsx')
  assert.match(tickets, /showTagFriends\(\{ status: eff, seats: ticketQty\(b\)/)
  assert.match(tickets, /<CompanionTagger\s+bookingId=\{b\.id\}/)
  // the free / pay-at-entry path passes the booking id to You're going
  assert.match(read('src/app/(public)/events/[id]/seats/SeatSelectionClientPage.tsx'), /bookingId=\{contributionMoment\.bookingId\}/)
})

console.log(`\n${passed} passed`)
