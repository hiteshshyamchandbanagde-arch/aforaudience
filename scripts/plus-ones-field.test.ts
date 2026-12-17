// QA walkthrough 30 Nov 2026 (Hitesh) - the organiser's "+1 per artist"
// field (create + edit event) said the +1 is "included in the artist's spot
// fee" (only true for Buy-in) and gave no hint that a +1 - an audience
// reservation - cannot happen while tickets (W3) are closed. Regression
// shape: on origin/qa the English hint mentions the spot fee and neither
// form shows a W3 note by the field, so this fails; on the branch it passes.
//
//   npx tsx scripts/plus-ones-field.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('English +1 hint no longer talks about the spot fee', () => {
  const en = readFileSync('src/lib/i18n/dictionaries/en.ts', 'utf8')
  const hints = [...en.matchAll(/plusOnesHint: "([^"]*)"/g)].map((m) => m[1])
  assert.equal(hints.length, 2)
  for (const h of hints) {
    assert.ok(!/spot fee/i.test(h), h)
    assert.match(h, /reserve a seat/)
  }
})

for (const file of ['src/app/dashboard/organiser/events/create/page.tsx', 'src/app/dashboard/organiser/events/[id]/edit/page.tsx']) {
  test(`${file}: W3 note by the +1 field while tickets are closed`, () => {
    const src = readFileSync(file, 'utf8')
    assert.match(src, /const ticketsOpenForPlusOnes = useLaunchWaves\(\)\.W3/)
    const hintAt = src.indexOf('.plusOnesHint}')
    const note = src.slice(hintAt, hintAt + 500)
    assert.match(note, /\{!ticketsOpenForPlusOnes && \(/)
    assert.match(note, /<WaveSoonNote wave="W3" compact>\{tr\.launchWaves\.ticketsSoon\}<\/WaveSoonNote>/)
  })
}

console.log(`\n${passed} passed`)
