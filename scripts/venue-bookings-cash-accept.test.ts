// BUG-2612-004 - source checks for the venue owner Bookings page after
// "Accept as cash only". Run with tsx:
//
//   npx tsx scripts/venue-bookings-cash-accept.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const root = join(__dirname, '..')
const page = readFileSync(join(root, 'src/app/dashboard/venue/bookings/page.tsx'), 'utf8')
const panel = readFileSync(join(root, 'src/components/dashboard/DirectPayBookings.tsx'), 'utf8')

test('cash-only accept shows cashAcceptedToast, not "Booking confirmed."', () => {
  assert.match(page, /cashOnly \? v\.cashAcceptedToast : v\.confirmedToast/)
})

test('venue bookings page refetches when the direct-pay panel changes', () => {
  assert.match(page, /<DirectPayBookings[^>]*side="VENUE_OWNER"[^>]*onChange=\{fetchBookings\}/)
})

test('tiles come from venueRevenueTiles (accepted-unpaid in Pending value)', () => {
  assert.match(page, /venueRevenueTiles\(bookings\)/)
})

test('DirectPayBookings calls onChange after a successful action', () => {
  assert.match(panel, /onChange\?: \(\) => void/)
  assert.match(panel, /if \(res\.ok\) onChange\?\.\(\)/)
})

test('every dictionary has a non-empty cashAcceptedToast', () => {
  const dir = join(root, 'src/lib/i18n/dictionaries')
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    const src = readFileSync(join(dir, f), 'utf8')
    assert.match(src, /cashAcceptedToast: "[^"]+"/, `${f} is missing cashAcceptedToast`)
  }
})

console.log(`\n${passed} venue-bookings-cash-accept self-tests passed`)
