// One 7-day refund rule, part B item 0 - one clock per cancel.
//
// The cancel routes decide the outcome with their own `now`; the refund step
// (refundVenueBooking / refundArtistPayment) used to read `new Date()` again.
// A cancel at 23:59:59 India time on day 7 could then store "full refund"
// and refund nothing at 00:00:01. This test pins both halves:
//   1. the decision functions do flip across that midnight (so the clock
//      handed to them matters), and give FULL when handed the route's clock;
//   2. every refund call in the cancel routes and cancelEvent passes the
//      route's `now` (source check), so both steps read the same clock.
// Regression shape: on origin/qa the routes call the refund without `now`
// (and the 7-day rule module is missing), so this fails; on the branch it passes.
//
//   npx tsx scripts/refund-one-clock.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { venueRefundDecision } from '../src/lib/venue-online-pay'
import { artistRefundDecision } from '../src/lib/artist-online-pay'

let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`not ok - ${name}`)
    console.error(err)
  }
}

// Show on 20 Jan 2027 (India). Day 7 before = 13 Jan.
const show = new Date('2027-01-20T19:30:00+05:30')
const decidedAt = new Date('2027-01-13T23:59:59+05:30') // the route's `now`
const refundStepAt = new Date('2027-01-14T00:00:01+05:30') // a second clock read 2s later

const venueRow = { onlinePaymentId: 'pay_test', onlineAmountPaise: 500000, onlineRefundStatus: null }
const buyInRow = {
  compensationType: 'BUY_IN', feeAmount: null, buyInAmount: 500,
  onlinePaymentId: 'pay_test', onlineAmountPaise: 50000, onlineRefundStatus: null, cancelledBy: null,
} as unknown as Parameters<typeof artistRefundDecision>[0]['row']

test('venue: organiser cancel decided 23:59:59 on day 7 is full with the route clock', () => {
  const d = venueRefundDecision(venueRow, 'organiser_cancelled', { showDate: show, now: decidedAt })
  assert.deepEqual(d, { refund: true, amountPaise: 500000 })
})

test('venue: a second clock read at 00:00:01 would refund nothing (why one clock matters)', () => {
  const d = venueRefundDecision(venueRow, 'organiser_cancelled', { showDate: show, now: refundStepAt })
  assert.equal(d.refund, false)
})

test('artist: buy-in withdraw decided 23:59:59 on day 7 is full with the route clock', () => {
  const d = artistRefundDecision({ row: buyInRow, trigger: 'artist_withdrew', eventDate: show, now: decidedAt })
  assert.deepEqual(d, { refund: true, amountPaise: 50000 })
})

test('artist: a second clock read at 00:00:01 would refund nothing (why one clock matters)', () => {
  const d = artistRefundDecision({ row: buyInRow, trigger: 'artist_withdrew', eventDate: show, now: refundStepAt })
  assert.equal(d.refund, false)
})

// Every refund call in these files must hand over the caller's clock.
const CALLERS: { file: string; fn: string; nowArg: RegExp }[] = [
  { file: 'src/app/api/venue-bookings/[id]/direct-pay/route.ts', fn: 'refundVenueBooking', nowArg: /,\s*undefined,\s*now\s*\)$/ },
  { file: 'src/app/api/performances/[id]/direct-pay/route.ts', fn: 'refundArtistPayment', nowArg: /\bnow\b/ },
  { file: 'src/app/api/performances/[id]/cancel/route.ts', fn: 'refundArtistPayment', nowArg: /\bnow: (cancelNow|withdrawNow|leaveNow)\b/ },
  { file: 'src/lib/event-cancel.server.ts', fn: 'refundVenueBooking', nowArg: /,\s*undefined,\s*now\s*\)$/ },
  { file: 'src/lib/event-cancel.server.ts', fn: 'refundArtistPayment', nowArg: /\{\s*now\s*\}\s*\)$/ },
]

/** The text of each `fn(...)` call in `src`, balanced parentheses. */
function calls(src: string, fn: string): string[] {
  const out: string[] = []
  const re = new RegExp(`await ${fn}\\(`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    let depth = 0
    let i = m.index + m[0].length - 1
    for (; i < src.length; i++) {
      if (src[i] === '(') depth++
      else if (src[i] === ')' && --depth === 0) break
    }
    out.push(src.slice(m.index, i + 1))
  }
  return out
}

for (const c of CALLERS) {
  test(`${c.file}: every ${c.fn} call passes the cancel's own now`, () => {
    const found = calls(readFileSync(c.file, 'utf8'), c.fn)
    assert.ok(found.length > 0, `no ${c.fn} call found`)
    for (const call of found) assert.match(call, c.nowArg, `missing the route's now: ${call}`)
  })
}

if (failed) {
  console.error(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
