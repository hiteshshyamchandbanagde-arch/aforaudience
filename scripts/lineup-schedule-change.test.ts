// Batch 4 C item 3 (25 Dec 2026) - artists in the lineup get the same
// date / time / city / venue offer as ticket holders: Stay, or Leave with
// everything back. Online buy-in: full refund with its own trigger
// (schedule_changed), whatever the 7-day rule says; a carried buy-in once.
// A fee the organiser paid: never auto-refunded (the artist repays it).
// Fails on origin/qa: lineupRefundOffer and the schedule_changed trigger do not exist.
//   npx tsx scripts/lineup-schedule-change.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { artistRefundDecision } from '../src/lib/artist-online-pay'
import { carryRefundQualifies, carryRefundTargets } from '../src/lib/buyin-carry'
import { eventStartInstant } from '../src/lib/refund-policy'
import { lineupLeaveData, lineupLeftOrganiserPush, lineupOfferUntil, lineupRefundOffer } from '../src/lib/venue-change-refund'

// The back-fill test imports a server file (prisma client, never connected).
process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:1/none'

let passed = 0
const queue: Promise<void> = Promise.resolve()
let chain = queue
function test(name: string, fn: () => void | Promise<void>) {
  chain = chain.then(async () => {
    await fn()
    passed++
    console.log(`ok - ${name}`)
  })
}

const H = 3_600_000
const M = 60_000
const ev = { status: 'PUBLISHED', date: '2027-01-30T00:00:00.000Z', startTime: '19:00', scheduleChangedAt: '2027-01-20T10:00:00Z', venue: { city: 'Pune' } }
const START = eventStartInstant(ev.date, ev.startTime)
const NOW = new Date(START.getTime() - 3 * 24 * H) // 3 days before the show: inside the 7-day rule
const perf = { cancelledAt: null, createdAt: '2027-01-01T10:00:00Z', agreedStartAt: new Date(START.getTime() - 2 * H), agreedCity: 'Pune' }

test('moved 2 h later: the row gets the offer, until 24 h before the new start', () => {
  const o = lineupRefundOffer({ performance: perf, event: ev, venueBookings: [], now: NOW })
  assert.deepEqual(o, { open: true, kind: 'schedule_changed', until: new Date(START.getTime() - 24 * H) })
  assert.deepEqual(lineupOfferUntil(o, START), new Date(START.getTime() - 24 * H))
})

test('45:00 later: no offer; 46 min: offer (same rule as tickets)', () => {
  assert.equal(lineupRefundOffer({ performance: { ...perf, agreedStartAt: new Date(START.getTime() - 45 * M) }, event: ev, venueBookings: [], now: NOW }).open, false)
  assert.equal(lineupRefundOffer({ performance: { ...perf, agreedStartAt: new Date(START.getTime() - 46 * M) }, event: ev, venueBookings: [], now: NOW }).open, true)
})

test('city changed: offer; never back-filled (null agreed): no offer', () => {
  assert.equal(lineupRefundOffer({ performance: { ...perf, agreedStartAt: START, agreedCity: 'Mumbai' }, event: ev, venueBookings: [], now: NOW }).open, true)
  assert.equal(lineupRefundOffer({ performance: { ...perf, agreedStartAt: null, agreedCity: null }, event: ev, venueBookings: [], now: NOW }).open, false)
})

test('a cancelled row, a cancelled or completed event: no offer', () => {
  assert.equal(lineupRefundOffer({ performance: { ...perf, cancelledAt: NOW }, event: ev, venueBookings: [], now: NOW }).open, false)
  assert.equal(lineupRefundOffer({ performance: perf, event: { ...ev, status: 'CANCELLED' }, venueBookings: [], now: NOW }).open, false)
  assert.equal(lineupRefundOffer({ performance: perf, event: { ...ev, status: 'COMPLETED' }, venueBookings: [], now: NOW }).open, false)
})

test('changed inside 48 h of the new start: open until the start (the 24 h artist cancel block does not apply)', () => {
  const late = { ...ev, scheduleChangedAt: new Date(START.getTime() - 30 * H) }
  const o = lineupRefundOffer({ performance: perf, event: late, venueBookings: [], now: new Date(START.getTime() - 2 * H) })
  assert.deepEqual(o, { open: true, kind: 'schedule_changed', until: START })
})

const paidBuyIn = { compensationType: 'BUY_IN', buyInAmount: 500, feeAmount: null, onlinePaymentId: 'pay_1', onlineAmountPaise: 50000, onlineRefundStatus: null } as never
const paidFee = { compensationType: 'PAID', feeAmount: 1000, buyInAmount: null, onlinePaymentId: 'pay_2', onlineAmountPaise: 100000, onlineRefundStatus: null } as never

test('online buy-in, left inside the offer 3 days before: FULL refund (the 7-day rule would give none)', () => {
  assert.deepEqual(artistRefundDecision({ row: paidBuyIn, trigger: 'schedule_changed', eventDate: ev.date, now: NOW }), { refund: true, amountPaise: 50000 })
  assert.equal(artistRefundDecision({ row: paidBuyIn, trigger: 'artist_withdrew', eventDate: ev.date, now: NOW }).refund, false)
})

test('fee the organiser paid online: never auto-refunded, the artist repays it (fee_repay_due)', () => {
  assert.deepEqual(artistRefundDecision({ row: paidFee, trigger: 'schedule_changed', eventDate: ev.date, now: NOW }), { refund: false, reason: 'fee_repay_due' })
})

test('refund once: a row already refunding is never refunded again (double tap)', () => {
  const claimed = { ...(paidBuyIn as object), onlineRefundStatus: 'PENDING' } as never
  assert.deepEqual(artistRefundDecision({ row: claimed, trigger: 'schedule_changed', eventDate: ev.date, now: NOW }), { refund: false, reason: 'already_refunding' })
})

test('carried buy-in: the chain comes back once, rows already refunding are skipped', () => {
  assert.equal(carryRefundQualifies({ trigger: 'schedule_changed', cancelledBy: null, eventDate: ev.date, now: NOW }), true)
  const rows = [
    { id: 'a', buyInCarriedFromId: null, onlinePaymentId: 'pay_a', onlineAmountPaise: 30000, onlineRefundStatus: null },
    { id: 'b', buyInCarriedFromId: 'a', onlinePaymentId: 'pay_b', onlineAmountPaise: 20000, onlineRefundStatus: null },
    { id: 'c', buyInCarriedFromId: 'b', onlinePaymentId: null, onlineAmountPaise: null, onlineRefundStatus: null },
  ]
  assert.deepEqual([...carryRefundTargets(rows, 'c')].sort(), ['a', 'b'])
  const afterFirst = rows.map((r) => (r.id === 'a' || r.id === 'b' ? { ...r, onlineRefundStatus: 'PENDING' } : r))
  assert.deepEqual(carryRefundTargets(afterFirst, 'c'), [], 'a second tap finds nothing left to refund')
})

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('agreed start and city set on EVERY place that creates a Performance', () => {
  const files: string[] = []
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.tsx?$/.test(n) && /\.performance\.create\(/.test(readFileSync(p, 'utf8'))) files.push(p)
    }
  }
  walk('src')
  assert.equal(files.length, 5, `five creation paths, found: ${files.join(', ')}`)
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    let at = src.indexOf('.performance.create(')
    while (at !== -1) {
      const data = src.slice(at, at + 400)
      assert.match(data, /\.\.\.\(await lineupAgreedSchedule\(tx, /, `${f} spreads the agreed values`)
      at = src.indexOf('.performance.create(', at + 1)
    }
  }
})

test('change saved: active lineup rows never back-filled get the OLD values, in the same transaction', async () => {
  const { backfillAgreedSchedule } = await import('../src/lib/schedule-change.server')
  const calls: { table: string; arg: any }[] = []
  const tx = {
    booking: { updateMany: async (arg: unknown) => void calls.push({ table: 'booking', arg }) },
    performance: { updateMany: async (arg: unknown) => void calls.push({ table: 'performance', arg }) },
  }
  const old = { startAt: new Date('2027-01-30T13:30:00Z'), city: 'Pune' }
  await backfillAgreedSchedule(tx, 'ev1', old)
  const perf = calls.find((c) => c.table === 'performance')!
  assert.deepEqual(perf.arg, { where: { eventId: 'ev1', agreedStartAt: null, cancelledAt: null }, data: { agreedStartAt: old.startAt, agreedCity: 'Pune' } })
  const patch = read('src/app/api/events/[id]/route.ts')
  const txAt = patch.indexOf('prisma.$transaction(async (tx: any)')
  assert.ok(patch.indexOf('backfillAgreedSchedule(tx, id, schedulePlan.old)', txAt) > txAt, 'inside the PATCH transaction')
})

test('Leave writes: online buy-in refunded automatically (nothing due by hand); cash/UPI or a paid fee: DUE in 7 days', () => {
  const now = new Date('2027-01-28T10:00:00Z')
  assert.deepEqual(lineupLeaveData({ directPayStatus: 'CONFIRMED', compensationType: 'BUY_IN', buyInAmount: 500, onlinePaymentId: 'pay_1' }, now), { cancelledAt: now, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED', directRefundStatus: null })
  assert.deepEqual(lineupLeaveData({ directPayStatus: 'CONFIRMED', compensationType: 'BUY_IN', buyInAmount: 500 }, now), { cancelledAt: now, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED', directRefundStatus: 'DUE' })
  assert.deepEqual(lineupLeaveData({ directPayStatus: 'CONFIRMED', compensationType: 'PAID', feeAmount: 1000, onlinePaymentId: 'pay_2' }, now), { cancelledAt: now, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED', directRefundStatus: 'DUE' })
  assert.deepEqual(lineupLeaveData({ directPayStatus: 'AWAITING_PAYMENT', compensationType: 'PAID', feeAmount: 1000 }, now), { cancelledAt: now, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED' })
  assert.deepEqual(lineupLeaveData({ directPayStatus: null, compensationType: 'FREE' }, now), { cancelledAt: now, cancelledBy: 'ARTIST' })
})

// Batch 4 C2 item 5 - PAID_MARKED ended the step with nothing due, so money really sent was forgotten.
test('Leave with the payment marked as paid, not yet confirmed: DUE like a confirmed one; awaiting payment: nothing due', () => {
  const now = new Date('2027-01-28T10:00:00Z')
  const done = { cancelledAt: now, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED' }
  assert.deepEqual(lineupLeaveData({ directPayStatus: 'PAID_MARKED', compensationType: 'BUY_IN', buyInAmount: 500 }, now), { ...done, directRefundStatus: 'DUE' })
  assert.deepEqual(lineupLeaveData({ directPayStatus: 'PAID_MARKED', compensationType: 'PAID', feeAmount: 1000 }, now), { ...done, directRefundStatus: 'DUE' })
  assert.deepEqual(lineupLeaveData({ directPayStatus: 'AWAITING_PAYMENT', compensationType: 'BUY_IN', buyInAmount: 500 }, now), done)
})

test('organiser push: names the artist, says who pays back, waitlist fill', () => {
  const fmt = (n: number) => `Rs ${n}`
  assert.equal(
    lineupLeftOrganiserPush({ artistName: 'Asha', eventTitle: 'Open Mic', amount: 500, kind: 'BUY_IN', autoRefund: true, filledFromWaitlist: true, formatMoney: fmt }).body,
    'Asha left Open Mic after the change. The Rs 500 buy-in goes back to them in full from your Razorpay account. A spot was filled from the waitlist.',
  )
  assert.match(lineupLeftOrganiserPush({ artistName: 'Asha', eventTitle: 'Open Mic', amount: 1000, kind: 'PAID', autoRefund: false, filledFromWaitlist: false, formatMoney: fmt }).body, /they pay it back in full within 7 days\.$/)
  assert.equal(lineupLeftOrganiserPush({ artistName: 'Asha', eventTitle: 'Open Mic', amount: 0, kind: null, autoRefund: false, filledFromWaitlist: false, formatMoney: fmt }).body, 'Asha left Open Mic after the change.')
})

test('cancel route: the open offer is checked before the 24 h block; one leave per row; refund trigger schedule_changed; waitlist', () => {
  const src = read('src/app/api/performances/[id]/cancel/route.ts')
  const offer = src.indexOf('lineupRefundOffer(')
  assert.ok(offer > 0 && offer < src.indexOf('TWENTY_FOUR_HOURS_MS)'), 'offer before the 24 h block')
  const branch = src.slice(offer, src.indexOf('TWENTY_FOUR_HOURS_MS)'))
  assert.match(branch, /updateMany\(\{ where: \{ id, cancelledAt: null \}, data \}\)/)
  assert.match(branch, /refundArtistPayment\(performance\.id, 'schedule_changed'/)
  assert.match(branch, /promoteNextWaitlisted\(performance\.event\)/)
  assert.ok(branch.indexOf('res.count === 0') < branch.indexOf('refundArtistPayment('), 'a second tap stops before any refund')
})

test('Stay route: the current start and city become the agreed values', () => {
  const src = read('src/app/api/performances/[id]/keep-schedule/route.ts')
  assert.match(src, /prisma\.performance\.update\(\{ where: \{ id \}, data: agreedScheduleOf\(row\.event\) \}\)/)
  assert.match(src, /row\.artist\.userId !== user\.id && user\.role !== 'ADMIN'/)
})

void chain.then(() => console.log(`\n${passed} passed.`), (err) => {
  console.error(err)
  process.exit(1)
})
