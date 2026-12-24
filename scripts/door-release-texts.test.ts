// Batch 3 item 2 (23 Dec 2026) - the pay-at-door release time is shown before
// booking, on My Tickets, the ticket PDF and the ticket email, in all 12
// dictionaries, and the door screen has its strings. Source checks.
// Fails on origin/qa: none of these exist there.
//   npx tsx scripts/door-release-texts.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('before booking: the seats page shows the release line for pay-at-door events', () => {
  const s = read('src/app/(public)/events/[id]/seats/SeatSelectionClientPage.tsx')
  assert.match(s, /data-afa-door-release-note/)
  assert.match(s, /tr\.payAtEntry\.doorReleaseLateNote : tr\.payAtEntry\.doorReleaseNote/)
})

test('My Tickets: server sends doorRelease, page shows the translated line', () => {
  assert.match(read('src/app/api/bookings/my/route.ts'), /const doorRelease = ticketDoorRelease\(/)
  const page = read('src/app/tickets/page.tsx')
  assert.match(page, /data-afa-door-release-note/)
  assert.match(page, /b\.doorRelease\.late \? tr\.payAtEntry\.doorReleaseLateNote : tr\.payAtEntry\.doorReleaseNote/)
})

test('PDF (download and email attachment) and the email body carry the line', () => {
  assert.match(read('src/app/api/bookings/[id]/ticket/route.ts'), /doorReleaseNote: ticketDoorReleaseNote\(booking, booking\.event\)/)
  const delivery = read('src/lib/ticket-delivery.ts')
  assert.match(delivery, /doorReleaseNote: ticketDoorReleaseNote\(booking, booking\.event\)/)
  assert.match(delivery, /doorReleaseNote: ticketData\.doorReleaseNote/)
  assert.match(read('src/lib/ticket-pdf.ts'), /if \(t\.doorReleaseNote\)/)
  assert.match(read('src/lib/email.ts'), /input\.doorReleaseNote \? `<p data-afa-door-release-note/)
})

test('door screen: release time, wait-15 button, released line and full refusal', () => {
  const s = read('src/app/dashboard/organiser/events/[id]/checkin/page.tsx')
  for (const k of ['data-afa-door-release-at', 'data-afa-door-wait-more', 'data-afa-door-released', 'case DOOR_RELEASED_FULL:', "/door-release`"]) assert.ok(s.includes(k), k)
})

test('all 12 dictionaries have the new strings with their placeholders', () => {
  const dir = new URL('../src/lib/i18n/dictionaries/', import.meta.url)
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'))
  assert.equal(files.length, 12)
  const keys: [string, string[]][] = [
    ['doorReleaseNote', ['{time}']],
    ['doorReleaseLateNote', ['{time}']],
    ['releasedLine', ['{time}', '{n}']],
    ['reasonReleasedFull', ['{time}', '{n}']],
    ['releaseAtLine', ['{time}']],
    ['waitMore', []],
    ['waitMoreFailed', []],
  ]
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8')
    for (const [k, ph] of keys) {
      const m = src.match(new RegExp(`\\n\\s+${k}: ("(?:[^"\\\\]|\\\\.)*")`))
      assert.ok(m, `${f}: ${k}`)
      for (const p of ph) assert.ok(m![1].includes(p), `${f}: ${k} keeps ${p}`)
    }
  }
})

console.log(`\n${passed} passed`)
