// Batch 2 (24 Dec 2026) - a ticket used at the door (paid there, the buyer
// in, or only a guest in) can't be cancelled: PATCH /api/bookings/[id]
// refuses it (isCheckedIn -> 409, cancelBlockedAtDoor -> 400 USED_AT_DOOR).
// My Tickets still showed "Cancel ticket" (and the full refund offer) for a
// ticket paid at the door or where only a guest had entered. Now
// /api/bookings/my sends usedAtDoor and the card hides both. Run with tsx:
//
//   npx tsx scripts/used-at-door-cancel.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as door from '../src/lib/door-entry-payment'
import { isCheckedIn } from '../src/lib/refund-policy'

let passed = 0
let failures = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    passed++
    console.log(`ok - ${name}`)
  } catch (e) {
    failures++
    console.log(`not ok - ${name}\n  ${(e as Error).message.split('\n').join('\n  ')}`)
  }
}

type Used = (b: { entryPaidAt?: string | null; checkedInAt?: string | null; companionTags?: { status: string; checkedInAt?: string | null }[] }) => boolean
const used = (door as unknown as { bookingUsedAtDoor?: Used }).bookingUsedAtDoor
const AT = '2026-12-24T14:00:00.000Z'

test('bookingUsedAtDoor is exported and agrees with cancelBlockedAtDoor', () => {
  assert.equal(typeof used, 'function')
  assert.equal(used!({}), false)
  assert.equal(door.cancelBlockedAtDoor({}, 0), null)
})

test('paid at the door, nobody in yet: used (API refuses USED_AT_DOOR)', () => {
  assert.equal(used!({ entryPaidAt: AT }), true)
  assert.equal(door.cancelBlockedAtDoor({ entryPaidAt: AT }, 0), door.USED_AT_DOOR_MESSAGE)
})

test('only a guest entered: used; the buyer is not checked in, so isCheckedIn alone missed it', () => {
  const b = { checkedInAt: null, companionTags: [{ status: 'ACCEPTED', checkedInAt: AT }] }
  assert.equal(isCheckedIn(b), false)
  assert.equal(used!(b), true)
})

test('a declined or pending guest with a stray time does not count; none in = not used', () => {
  assert.equal(used!({ companionTags: [{ status: 'DECLINED', checkedInAt: AT }, { status: 'PENDING', checkedInAt: AT }] }), false)
  assert.equal(used!({ companionTags: [{ status: 'ACCEPTED', checkedInAt: null }] }), false)
})

test('the buyer in: used (and isCheckedIn)', () => {
  assert.equal(used!({ checkedInAt: AT }), true)
  assert.equal(isCheckedIn({ checkedInAt: AT }), true)
})

const my = readFileSync('src/app/api/bookings/my/route.ts', 'utf8')
test('/api/bookings/my: sends usedAtDoor, no refund offer when used, guest times stripped', () => {
  assert.match(my, /checkedInAt: true,/)
  assert.match(my, /const usedAtDoor = bookingUsedAtDoor\(/)
  assert.match(my, /if \(b\.status !== 'CONFIRMED' \|\| usedAtDoor\) return b/)
  assert.match(my, /companionTags: \(b\.companionTags \?\? \[\]\)\.map\(\(\{ checkedInAt: _in, \.\.\.t \}/)
})

const page = readFileSync('src/app/tickets/page.tsx', 'utf8')
test('My Tickets: Cancel ticket hidden when used at the door or paid there', () => {
  assert.match(page, /!isPastEvent\(b\) && !isCheckedIn\(b\) && !b\.usedAtDoor && !b\.entryPaidAt && \(/)
})

const patch = readFileSync('src/app/api/bookings/[id]/route.ts', 'utf8')
test('PATCH keeps both guards, before every refund path (offer, PENDING, paid)', () => {
  const i = patch.indexOf('if (isCheckedIn(booking))')
  const d = patch.indexOf('cancelBlockedAtDoor(booking, guestsIn)')
  assert.ok(i > 0 && d > 0)
  assert.ok(i < patch.indexOf('loadVenueChangeOffer(booking, new Date())'))
  assert.ok(d < patch.indexOf('// Free events (totalAmount 0'))
  assert.ok(d < patch.indexOf('booking.payment.razorpayAccountId)'))
  assert.match(patch, /companionTag\.count\(\{ where: \{ bookingId: id, status: 'ACCEPTED', checkedInAt: \{ not: null \} \} \}\)/)
})

console.log(`\n${passed} passed, ${failures} failed`)
if (failures > 0) process.exit(1)
