// Batch 3 item 2 (23 Dec 2026) - late arrival at the door: a released
// pay-at-door ticket is let in after payment only while its seats are still
// free (never oversells), decided under the event row lock taken before the
// booking row lock in every check-in path. Fails on origin/qa: the rule and
// the wiring do not exist there.
//   npx tsx scripts/door-release-readmit.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readmitFit, releasedDoorMessage, DOOR_RELEASED_FULL } from '../src/lib/door-release'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('flat: re-admit only when the whole booking fits', () => {
  assert.deepEqual(readmitFit({ mode: 'flat', need: { General: 2 }, totalSeats: 10, heldBySection: { General: 8 } }), { seatsLeft: 2, canReadmit: true })
  assert.deepEqual(readmitFit({ mode: 'flat', need: { General: 3 }, totalSeats: 10, heldBySection: { General: 8 } }), { seatsLeft: 2, canReadmit: false })
  assert.deepEqual(readmitFit({ mode: 'flat', need: { General: 1 }, totalSeats: 10, heldBySection: { General: 10 } }), { seatsLeft: 0, canReadmit: false })
  // over-sold already (should never happen): still a refusal, seats left 0
  assert.deepEqual(readmitFit({ mode: 'flat', need: { General: 1 }, totalSeats: 10, heldBySection: { General: 12 } }), { seatsLeft: 0, canReadmit: false })
})

test('oversell: the released seats were resold, the late arrival is refused; after a cancel, let in', () => {
  // 4-seat show, booking B (2 seats) released, two new bookers took 2 seats each.
  const afterResale = readmitFit({ mode: 'flat', need: { General: 2 }, totalSeats: 4, heldBySection: { General: 4 } })
  assert.equal(afterResale.canReadmit, false)
  // simulate sequential decisions under the lock: re-admit adds the need to held
  let held = 2
  const tryAdmit = (need: number) => {
    const r = readmitFit({ mode: 'flat', need: { General: need }, totalSeats: 4, heldBySection: { General: held } })
    if (r.canReadmit) held += need
    return r.canReadmit
  }
  assert.equal(tryAdmit(2), true)
  assert.equal(tryAdmit(1), false, 'second late arrival never pushes past capacity')
  assert.equal(held, 4)
})

test('tiers: each section must fit its own tier', () => {
  const tiers = [{ sectionName: 'Front', totalSeats: 5 }, { sectionName: 'Back', totalSeats: 10 }]
  assert.deepEqual(readmitFit({ mode: 'tiers', need: { Front: 2 }, tiers, heldBySection: { Front: 3, Back: 0 } }), { seatsLeft: 12, canReadmit: true })
  assert.equal(readmitFit({ mode: 'tiers', need: { Front: 2 }, tiers, heldBySection: { Front: 4, Back: 0 } }).canReadmit, false, 'Back has room but Front does not')
  assert.equal(readmitFit({ mode: 'tiers', need: { Gone: 1 }, tiers, heldBySection: {} }).canReadmit, false, 'a section no longer on sale')
})

test('numbered: the booking\'s own seats must be free', () => {
  assert.deepEqual(readmitFit({ mode: 'numbered', mySeatIds: ['a1', 'a2'], heldSeatIds: ['b1'], seatTotal: 10 }), { seatsLeft: 9, canReadmit: true })
  assert.equal(readmitFit({ mode: 'numbered', mySeatIds: ['a1', 'a2'], heldSeatIds: new Set(['a2']), seatTotal: 10 }).canReadmit, false, 'one of my seats was resold')
  assert.equal(readmitFit({ mode: 'numbered', mySeatIds: [], heldSeatIds: [], seatTotal: 10 }).canReadmit, false)
})

test('door messages', () => {
  assert.equal(releasedDoorMessage(new Date('2026-12-24T18:30:00+05:30'), 3), 'Released at 6:30 pm. Seats left: 3') // batch 4 D item 3: was 18:30 (one clock style)
  assert.equal(DOOR_RELEASED_FULL, 'DOOR_RELEASED_FULL')
})

test('every check-in path locks the event before the booking and runs the release step before the payment step', () => {
  for (const p of ['src/app/api/events/[id]/checkin/route.ts', 'src/app/api/events/[id]/checkin/companion/route.ts']) {
    const src = read(p)
    // the only booking-row lock is the one right after the event-row lock
    const fn = src.slice(src.indexOf('async function lockEventThenBooking'))
    assert.ok(fn.indexOf('FROM "Event" WHERE id = ${eventId} FOR UPDATE') >= 0, `${p}: event row locked`)
    assert.ok(fn.indexOf('FROM "Event"') < fn.indexOf('FROM "Booking"'), `${p}: event row first`)
    assert.equal((src.match(/FROM "Booking" WHERE id = \$\{[^}]+\} FOR UPDATE/g) || []).length, 1, `${p}: no other booking-only lock`)
    let i = 0
    let paths = 0
    while ((i = src.indexOf('await lockEventThenBooking(tx, eventId,', i)) !== -1) {
      const rest = src.slice(i)
      const rel = rest.indexOf('doorReleaseStep(tx, eventId,')
      const pay = Math.min(...['entryStep(tx,', 'entryPayStep(pay,'].map((k) => { const x = rest.indexOf(k); return x < 0 ? Infinity : x }))
      assert.ok(rel > 0 && rel < pay, `${p}: release step before the payment step`)
      paths++
      i += 10
    }
    assert.ok(paths >= 1, p)
  }
  const main = read('src/app/api/events/[id]/checkin/route.ts')
  assert.equal((main.match(/await lockEventThenBooking\(tx, eventId,/g) || []).length, 2, 'buyer QR and guest QR')
  const server = read('src/lib/door-release.server.ts')
  // re-claim is guarded so two scans never re-claim twice
  assert.match(server, /where: \{ id: bookingId, doorReleasedAt: \{ not: null \}, entryPaidAt: null, checkedInAt: null \}/)
})

console.log(`\n${passed} passed`)
