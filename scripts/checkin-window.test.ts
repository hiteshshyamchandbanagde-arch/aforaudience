// B6 item 9 - check-in opens on the day of the show (event time zone,
// Asia/Kolkata), server and UI; "1 ticket", not "1 tickets".
//
//   npx tsx scripts/checkin-window.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkInOpen, checkinPeopleLine, dayKey } from '../src/lib/checkin-window'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

async function main() {
  await test('event date stored as UTC midnight or IST midnight reads as the same IST day', () => {
    assert.equal(dayKey(new Date('2026-12-24T00:00:00Z')), '2026-12-24')
    assert.equal(dayKey(new Date('2026-12-23T18:30:00Z')), '2026-12-24') // 24 Dec 00:00 IST
  })

  await test('closed the day before, open on the day (IST), still open after', () => {
    const show = new Date('2026-12-24T00:00:00Z')
    assert.equal(checkInOpen(show, new Date('2026-12-23T18:29:00Z')), false) // 23 Dec 23:59 IST
    assert.equal(checkInOpen(show, new Date('2026-12-23T18:30:00Z')), true) // 24 Dec 00:00 IST
    assert.equal(checkInOpen(show, new Date('2026-12-24T15:00:00Z')), true)
    assert.equal(checkInOpen(show, new Date('2026-12-25T01:00:00Z')), true)
  })

  await test('a UTC-only day check would be wrong: 24 Dec 02:00 IST is still 23 Dec UTC', () => {
    const show = new Date('2026-12-24T00:00:00Z')
    const now = new Date('2026-12-23T20:30:00Z') // 24 Dec 02:00 IST
    assert.equal(checkInOpen(show, now), true)
    assert.equal(checkInOpen(show, now, 'UTC'), false)
  })

  await test('"1 ticket" at one, plural otherwise, in every locale', async () => {
    for (const id of ['en', 'hi', 'mr', 'te', 'ta', 'kn', 'ml', 'gu', 'bn', 'de', 'fr', 'es']) {
      const c = (await import(`../src/lib/i18n/dictionaries/${id}`)).default.organiserDashboard.checkin
      const one = checkinPeopleLine(c, { checkedInPeople: 1, people: 2, tickets: 1 })
      assert.doesNotMatch(one, /\{/, id)
      assert.match(one, /1/, id)
      assert.match(c.checkinOpensOn, /\{date\}/, id)
    }
    const en = (await import('../src/lib/i18n/dictionaries/en')).default.organiserDashboard.checkin
    assert.equal(checkinPeopleLine(en, { checkedInPeople: 1, people: 2, tickets: 1 }), '1 of 2 people checked in · 1 ticket')
    assert.equal(checkinPeopleLine(en, { checkedInPeople: 2, people: 3, tickets: 2 }), '2 of 3 people checked in · 2 tickets')
  })

  await test('server refuses before the day (scan + companion); page shows the notice', () => {
    for (const p of ['src/app/api/events/[id]/checkin/route.ts', 'src/app/api/events/[id]/checkin/companion/route.ts']) {
      assert.match(read(p), /if \(!checkInOpen\(event\.date\)\)/, p)
    }
    assert.match(read('src/app/api/events/[id]/checkin/route.ts'), /checkInOpen: checkInOpen\(event\.date\)/)
    const page = read('src/app/dashboard/organiser/events/[id]/checkin/page.tsx')
    assert.match(page, /counts\?\.checkInOpen === false/)
    assert.match(page, /data-afa-checkin-not-open/)
    assert.match(page, /checkinPeopleLine\(c,/)
  })

  await test('B7 item 6: guest QR and the banner Check in button get the plain "opens on the day" message', () => {
    const route = read('src/app/api/events/[id]/checkin/route.ts')
    // the day check runs before the guest-code branch, so a guest QR is refused too
    assert.ok(route.indexOf('if (!checkInOpen(event.date))') < route.indexOf('normalizeGuestCode(code)'))
    const page = read('src/app/dashboard/organiser/events/[id]/checkin/page.tsx')
    // the banner Check in button shows the refusal instead of doing nothing
    assert.match(page, /if \(data\?\.reason === CHECKIN_NOT_OPEN\) \{[\s\S]{0,200}setLastResult\(\{ ok: false, reason: CHECKIN_NOT_OPEN/)
    // the banner title is the plain line, not "Not valid"
    assert.match(page, /lastResult\.reason === CHECKIN_NOT_OPEN \? <span data-afa-checkin-not-open-result>\{c\.reasonCheckinNotOpen\}/)
  })

  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
