// Batch 3 item 2 (23 Dec 2026) - released pay-at-door seats go back on sale
// everywhere seats are counted (GA, tiers, numbered seats), the booking API
// releases due bookings itself, and reads show a due booking as NO_SHOW.
// Fails on origin/qa: doorReleasedAt and src/lib/door-release*.ts do not exist.
//   npx tsx scripts/door-release-capacity.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { holdsCapacity, holdingBookingWhere, seatsHeld, OCCUPANCY_BOOKING_SELECT, toOccupancyBooking } from '../src/lib/event-occupancy'
import { effectiveAttendance } from '../src/lib/pay-at-entry'
import { classifySale } from '../src/lib/sales-split'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('a released CONFIRMED booking holds no capacity; others unchanged', () => {
  const now = new Date()
  assert.equal(holdsCapacity({ status: 'CONFIRMED', seats: { General: 2 } }, now), true)
  assert.equal(holdsCapacity({ status: 'CONFIRMED', doorReleasedAt: null, seats: { General: 2 } }, now), true)
  assert.equal(holdsCapacity({ status: 'CONFIRMED', doorReleasedAt: now, seats: { General: 2 } }, now), false)
  assert.equal(
    seatsHeld([
      { status: 'CONFIRMED', seats: { General: 2 } },
      { status: 'CONFIRMED', doorReleasedAt: now, seats: { General: 3 } },
    ], now),
    2
  )
})

test('holdingBookingWhere and the occupancy select carry doorReleasedAt', () => {
  const w = holdingBookingWhere(new Date())
  assert.deepEqual(w.OR[0], { status: 'CONFIRMED', doorReleasedAt: null })
  assert.equal((OCCUPANCY_BOOKING_SELECT as Record<string, unknown>).doorReleasedAt, true)
  const b = toOccupancyBooking({ eventId: 'e', status: 'CONFIRMED', expiresAt: null, doorReleasedAt: new Date(), seats: { A: 1 }, _count: { plusOnes: 0 } })
  assert.equal(holdsCapacity(b), false)
})

test('every inline "holds capacity" filter in src/ excludes released bookings (numbered seats included)', () => {
  const files = execSync(`grep -rl "status: 'PENDING', OR: \\[{ expiresAt: null }" src`, { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
  assert.ok(files.length >= 5, files.join(','))
  for (const f of files) {
    const src = read(f)
    const re = /\{ status: 'CONFIRMED'[^}]*\},[^\n]*\n\s*\{ status: 'PENDING', OR: \[\{ expiresAt: null \}/g
    let m: RegExpExecArray | null
    let n = 0
    while ((m = re.exec(src))) {
      n++
      assert.match(m[0], /doorReleasedAt: null/, `${f}: ${m[0].split('\n')[0]}`)
    }
    assert.ok(n > 0 || /holdingBookingWhere/.test(src), f)
  }
})

test('booking API releases due bookings in its transaction, under the event lock, and pushes after', () => {
  const route = read('src/app/api/bookings/route.ts')
  const tx = route.indexOf('prisma.$transaction(')
  const rel = route.indexOf('releaseDueForEvent(tx, eventId, now)')
  const count = route.indexOf('seatsHeldBySection(existingBookings')
  assert.ok(tx > 0 && rel > tx && count > rel, 'release runs inside the tx before the capacity count')
  assert.match(route, /notifyDoorReleased\(doorReleasedIds\)/)
  // only pay-at-door shows from 30 min before the start pay for the extra queries and the lock
  assert.match(route, /if \(event\.paymentMode === 'PAY_AT_ENTRY' && now\.getTime\(\) >= eventStart\.getTime\(\) - DOOR_RELEASE_LEAD_MIN \* 60_000\) \{\n\s+doorReleasedIds = await releaseDueForEvent\(tx, eventId, now\)/)
  const server = read('src/lib/door-release.server.ts')
  assert.match(server, /SELECT id FROM "Event" WHERE id = \$\{eventId\} FOR UPDATE/)
})

test('reads: a due pay-at-door booking shows NO_SHOW before the cron writes it', () => {
  const ev = { date: '2026-12-24T00:00:00.000Z', startTime: '19:00', endTime: '21:00', doorReleaseExtraMin: 0 }
  const b = { status: 'CONFIRMED', attendance: 'RESERVED', checkedInAt: null, paymentMethod: 'AT_ENTRY', totalAmount: 400, entryPaidAt: null, doorReleasedAt: null, createdAt: new Date('2026-12-20T00:00:00Z'), companionTags: [] }
  assert.equal(effectiveAttendance(b, ev, new Date('2026-12-24T18:29:00+05:30')), 'RESERVED')
  assert.equal(effectiveAttendance(b, ev, new Date('2026-12-24T18:30:00+05:30')), 'NO_SHOW')
  assert.equal(effectiveAttendance({ ...b, companionTags: [{ checkedInAt: new Date() }] }, ev, new Date('2026-12-24T18:30:00+05:30')), 'RESERVED')
  assert.equal(effectiveAttendance({ ...b, paymentMethod: 'ONLINE' }, ev, new Date('2026-12-24T18:30:00+05:30')), 'RESERVED')
  assert.equal(effectiveAttendance({ ...b, totalAmount: 0 }, ev, new Date('2026-12-24T18:30:00+05:30')), 'RESERVED')
  // old callers without the new fields behave as before
  assert.equal(effectiveAttendance({ status: 'CONFIRMED', attendance: 'RESERVED' }, ev, new Date('2026-12-24T18:30:00+05:30')), 'RESERVED')
})

test('a released booking is not collected money (sales split: no-show)', () => {
  assert.equal(classifySale({ status: 'CONFIRMED', paymentMethod: 'AT_ENTRY', attendance: 'NO_SHOW', entryPaidAt: null }), 'noShow')
})

test('cron pass is wired, capped and isolated', () => {
  const route = read('src/app/api/cron/post-show-rating-prompts/route.ts')
  assert.match(route, /doorRelease = await doorReleasePass\(now, CRON_BATCH\)/)
  const server = read('src/lib/door-release.server.ts')
  const pass = server.slice(server.indexOf('export async function doorReleasePass'))
  assert.match(pass, /take,/)
})

console.log(`\n${passed} passed`)
