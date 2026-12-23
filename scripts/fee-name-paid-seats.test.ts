// B6 item 7 - the fee is "AforAudience fee" everywhere (checkout said
// "Booking fee"), and "Seats booked so far" counts paid seats only.
//
//   npx tsx scripts/fee-name-paid-seats.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { paidSeatsBooked } from '../src/lib/contribution-line'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}
const LOCALES = ['en', 'hi', 'mr', 'te', 'ta', 'kn', 'ml', 'gu', 'bn', 'de', 'fr', 'es']

async function main() {
  for (const id of LOCALES) {
    const dict = (await import(`../src/lib/i18n/dictionaries/${id}`)).default
    await test(`${id}: checkout, seats page, cancel sheet and home ledger name the AforAudience fee`, () => {
      for (const v of [dict.eventDetailPage.bookingFeeLabel, dict.ticketsPage.cancelSheetFeeLineTemplate, dict.homePage.feeBookingFeeLabel]) {
        assert.match(v, /AforAudience/, `${id}: ${v}`)
      }
    })
  }
  await test('en says exactly "AforAudience fee"', async () => {
    const en = (await import('../src/lib/i18n/dictionaries/en')).default
    assert.equal(en.eventDetailPage.bookingFeeLabel, 'AforAudience fee')
    assert.equal(en.homePage.feeBookingFeeLabel, 'AforAudience fee')
  })

  await test('paidSeatsBooked: confirmed only, no unpaid holds, +1 comps excluded by caller', () => {
    assert.equal(paidSeatsBooked([
      { status: 'CONFIRMED', numberedSeats: 0, sections: { GA: 2 } },
      { status: 'CONFIRMED', numberedSeats: 3, sections: {} },
      { status: 'PENDING', numberedSeats: 0, sections: { GA: 4 } },
      { status: 'CONFIRMED', numberedSeats: 0, sections: {} }, // a +1-only comp booking
    ]), 5)
    assert.equal(paidSeatsBooked([]), 0)
  })

  await test('booking API sends the paid count to the You\'re going screen', () => {
    const src = readFileSync(new URL('../src/app/api/bookings/[id]/route.ts', import.meta.url), 'utf8')
    assert.match(src, /seatsBooked: paidSeats,/)
    assert.match(src, /plusOnes: 0 \}\)/)
  })

  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
