// Batch 4 C2 item 1 (25 Dec 2026) - the data the artist's Stay / Leave box
// is drawn from (api/artists/me): open, kind, until, old and new values,
// and what leaving means for money. The client adds no rule.
//   npx tsx scripts/lineup-change-card.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { eventStartInstant } from '../src/lib/refund-policy'
import { lineupChangeCard, lineupLeaveMoney } from '../src/lib/lineup-change-card'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const H = 60 * 60 * 1000
const NOW = new Date('2027-01-20T10:00:00Z')
const ev = { status: 'PUBLISHED', date: '2027-02-01T00:00:00.000Z', startTime: '19:30', scheduleChangedAt: '2027-01-19T10:00:00Z', venue: { name: 'Hall B', city: 'Pune' } }
const start = eventStartInstant(ev.date, ev.startTime)
const row = { cancelledAt: null, createdAt: '2027-01-01T10:00:00Z', agreedStartAt: new Date(start.getTime() - 2 * H), agreedCity: 'Pune', compensationType: 'FREE', feeAmount: null, buyInAmount: null, directPayStatus: null }

test('moved 2 h: open, until 24 h before the new start, old and new start, free slot = no money', () => {
  const c = lineupChangeCard({ performance: row, event: ev, venueBookings: [], now: NOW })
  assert.equal(c.open, true)
  if (!c.open) return
  assert.equal(c.kind, 'schedule_changed')
  assert.equal(c.until, new Date(start.getTime() - 24 * H).toISOString())
  assert.equal(c.was.startAt, new Date(start.getTime() - 2 * H).toISOString())
  assert.equal(c.now.startAt, start.toISOString())
  assert.equal(c.money, 'none')
})

test('offer closed (kept / never changed / cancelled): no box', () => {
  assert.deepEqual(lineupChangeCard({ performance: { ...row, agreedStartAt: start }, event: ev, venueBookings: [], now: NOW }), { open: false })
  assert.deepEqual(lineupChangeCard({ performance: { ...row, cancelledAt: NOW }, event: ev, venueBookings: [], now: NOW }), { open: false })
  assert.deepEqual(lineupChangeCard({ performance: row, event: ev, venueBookings: [], now: new Date(start.getTime() - 23 * H) }), { open: false })
})

test('money: buy-in paid = refund (online or not); fee paid (or marked paid) = fee_paid; waiting = none', () => {
  assert.deepEqual(lineupLeaveMoney({ ...row, compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'CONFIRMED', onlinePaymentId: 'pay_1' }), { money: 'refund', amount: 500, online: true })
  assert.deepEqual(lineupLeaveMoney({ ...row, compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'PAID_MARKED' }), { money: 'refund', amount: 500, online: false })
  assert.deepEqual(lineupLeaveMoney({ ...row, compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'AWAITING_PAYMENT' }), { money: 'none', amount: 0, online: false })
  assert.deepEqual(lineupLeaveMoney({ ...row, compensationType: 'PAID', feeAmount: 1000, directPayStatus: 'CONFIRMED' }), { money: 'fee_paid', amount: 1000, online: false })
  assert.deepEqual(lineupLeaveMoney({ ...row, compensationType: 'PAID', feeAmount: 1000, directPayStatus: 'AWAITING_PAYMENT' }), { money: 'none', amount: 0, online: false })
})

test('venue moved: old venue named, until from the venue confirmed last', () => {
  const rows = [
    { status: 'CANCELLED', confirmedAt: '2026-12-20T10:00:00Z', venueId: 'v1', venue: { name: 'Old Hall', city: 'Pune' } },
    { status: 'CONFIRMED', confirmedAt: '2027-01-10T10:00:00Z', venueId: 'v2', venue: { name: 'Hall B', city: 'Pune' } },
  ]
  const c = lineupChangeCard({ performance: { ...row, agreedStartAt: start }, event: ev, venueBookings: rows, now: NOW })
  assert.equal(c.open, true)
  if (!c.open) return
  assert.equal(c.kind, 'venue_moved')
  assert.equal(c.was.venueName, 'Old Hall')
  assert.equal(c.now.venueName, 'Hall B')
  assert.equal(c.until, new Date(start.getTime() - 24 * H).toISOString())
})

test('api/artists/me sends changeOffer on each slot', () => {
  const src = readFileSync('src/app/api/artists/me/route.ts', 'utf8')
  assert.match(src, /changeOffer: p\.cancelledAt \? \{ open: false \} : lineupChangeCard\(/)
})

test('the box is on the dashboard AND the events list; Stay = keep-schedule, Leave = the existing cancel route', () => {
  for (const f of ['src/app/dashboard/artist/page.tsx', 'src/app/dashboard/artist/events/page.tsx']) assert.match(readFileSync(f, 'utf8'), /<LineupChangeBox/, f)
  const box = readFileSync('src/components/dashboard/LineupChangeBox.tsx', 'utf8')
  assert.match(box, /send\('keep-schedule'\)/)
  assert.match(box, /send\('cancel'\)/)
})

console.log(`\n${passed} passed.`)
