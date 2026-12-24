// 30 Nov walkthrough follow-up - resolveSupportedArtistName() names the
// artist a booking supports (+1 artist, else headliner).
//
// GEN-2612-016 (approved by Hitesh, 21 Dec) - the You're-going copy was
// replaced: the old "You're one of {count} people supporting ... every
// seat helps decide if this show happens" (counted bookings, "1 people",
// and claimed a minimum-audience rule that does not exist) is gone; the
// screen now counts SEATS (goingCopy). The old contributionLine()
// assertions were rewritten for the new copy, not loosened. Fails on
// origin/qa: goingCopy and the new dictionary keys do not exist there.
//
//   npx tsx scripts/contribution-line.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import en from '../src/lib/i18n/dictionaries/en'
import { goingCopy, bookingSeatCount, resolveSupportedArtistName } from '../src/lib/contribution-line'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const copy = en.checkoutPage
const u = (displayName: string | null, name: string) => ({ displayName, name })
const facts = { seats: 1, totalSeatsBooked: 1, isFirstBooking: true, seatsLeft: 99 as number | null, eventTitle: 'Open Mic Night' }

test('1 seat, first booking, seats left', () => {
  assert.deepEqual(goingCopy(copy, facts), {
    headline: "You're in – 1 seat",
    line: "You're the first to book for Open Mic Night.",
    leftLine: '99 seats left — bring more friends.',
  })
})

test('many seats, not first: total seats booked so far', () => {
  const c = goingCopy(copy, { ...facts, seats: 3, totalSeatsBooked: 17, isFirstBooking: false, seatsLeft: 33 })
  assert.equal(c.headline, "You're in – 3 seats")
  assert.equal(c.line, '17 seats booked so far for Open Mic Night.')
  assert.equal(c.leftLine, '33 seats left — bring more friends.')
})

test('exactly one seat left is singular', () => {
  assert.equal(goingCopy(copy, { ...facts, seatsLeft: 1 }).leftLine, '1 seat left — bring more friends.')
})

test('unlimited / unknown capacity or sold out: no "left" line', () => {
  assert.equal(goingCopy(copy, { ...facts, seatsLeft: null }).leftLine, null)
  assert.equal(goingCopy(copy, { ...facts, seatsLeft: 0 }).leftLine, null)
})

test('the total never reads lower than this booking', () => {
  assert.equal(goingCopy(copy, { ...facts, seats: 4, totalSeatsBooked: 2, isFirstBooking: false }).line, '4 seats booked so far for Open Mic Night.')
})

test('seat count: numbered seats win, else GA sections', () => {
  assert.equal(bookingSeatCount(2, { General: 5 }), 2)
  assert.equal(bookingSeatCount(0, { General: 2, Balcony: 1 }), 3)
  assert.equal(bookingSeatCount(0, {}), 0)
})

test('no "helps decide if this show happens" claim anywhere in src', () => {
  const hits: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(ts|tsx)$/.test(e.name) && /helps decide if this show happens|contributionLineAtEvent/.test(readFileSync(p, 'utf8'))) hits.push(p)
    }
  }
  walk('src')
  assert.deepEqual(hits, [])
})

test('the +1 artist wins over the headliner', () => {
  const lineup = [{ artist: { user: u('Headliner', 'h') } }]
  assert.equal(resolveSupportedArtistName([u(null, 'Plus One Artist')], lineup), 'Plus One Artist')
  assert.equal(resolveSupportedArtistName([], lineup), 'Headliner')
  assert.equal(resolveSupportedArtistName([u(null, 'x')], []), 'x')
  assert.equal(resolveSupportedArtistName([], []), null)
  assert.equal(resolveSupportedArtistName([u('', '')], [{ artist: { user: u(null, 'Raw Name') } }]), 'Raw Name')
})

test('every locale has the new lines with their placeholders', () => {
  const dir = 'src/lib/i18n/dictionaries'
  const want: Record<string, string[]> = {
    youreInSeatsOne: ['{seats}'],
    youreInSeatsMany: ['{seats}'],
    firstToBookLine: ['{event}'],
    seatsBookedSoFarLine: ['{totalSeats}', '{event}'],
    seatsLeftOne: ['{left}'],
    seatsLeftMany: ['{left}'],
    shareCta: [],
    linkCopied: [],
  }
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const src = readFileSync(`${dir}/${f}`, 'utf8')
    for (const [key, ph] of Object.entries(want)) {
      const m = src.match(new RegExp(`\\n\\s*${key}: "([^"]*)"`))
      assert.ok(m, `${f} ${key}`)
      for (const p of ph) assert.ok(m[1].includes(p), `${f} ${key} needs ${p}`)
    }
  }
})

test("the You're going screen uses goingCopy + a Share button; the API sends seat facts", () => {
  const src = readFileSync('src/components/ContributionMoment.tsx', 'utf8')
  assert.match(src, /goingCopy\(tr\.checkoutPage, \{ seats: seatCount, totalSeatsBooked: seatsBooked, isFirstBooking, seatsLeft, eventTitle \}\)/)
  assert.match(src, /shareLink\(/)
  assert.match(src, /data-afa-going-share/)
  const api = readFileSync('src/app/api/bookings/[id]/route.ts', 'utf8')
  // B6 item 7 (23 Dec) - "seats booked so far" now sends the paid count (paidSeats), not every held seat.
  for (const k of ['seatCount: thisSeats', 'isFirstBooking,', 'seatsBooked: paidSeats', 'seatsLeft,']) assert.ok(api.includes(k), k)
})

console.log(`\n${passed} passed`)
