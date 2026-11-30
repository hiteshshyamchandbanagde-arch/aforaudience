// QA walkthrough 30 Nov 2026 (Hitesh) - on Find gigs an artist could not
// tell whether a slot costs them, pays them, or neither ("Free / Exposure
// slot"), and the organiser's "+1 per artist" ask was not shown at all.
// Regression shape: on origin/qa the English compFree is "Free / Exposure
// slot", there is no paidNote / bringSupporters and the card renders no +1
// line, so this fails; on the branch it passes.
//
//   npx tsx scripts/artist-gig-card-copy.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import en from '../src/lib/i18n/dictionaries/en'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const a = en.artistDashboard

test('English labels say who pays whom', () => {
  assert.equal(a.compFree, 'No fee · Unpaid slot')
  assert.equal(a.compPaid, 'You earn {amount}')
  assert.equal(a.compBuyIn, 'You pay {amount} to perform')
  assert.match(a.paidNote, /directly by the organiser/)
  assert.match(a.paidNote, /not through AFA/)
  assert.ok(a.bringSupporters.includes('{n}'))
})

test('every locale has the new keys with the {n} placeholder', () => {
  const dir = 'src/lib/i18n/dictionaries'
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const src = readFileSync(`${dir}/${f}`, 'utf8')
    assert.match(src, /\n\s*paidNote: "/, `${f} paidNote`)
    const m = src.match(/\n\s*bringSupporters: "([^"]*)"/)
    assert.ok(m && m[1].includes('{n}'), `${f} bringSupporters with {n}`)
  }
})

test('Find gigs card renders the paid note and the +1 ask', () => {
  const src = readFileSync('src/app/dashboard/artist/events/page.tsx', 'utf8')
  assert.match(src, /event\.defaultCompensationType === 'PAID' && \(\s*<p data-afa-paid-note/)
  assert.match(src, /\(event\.plusOnesRequired \?\? 0\) > 0 && \(/)
  assert.match(src, /a\.bringSupporters\.replace\('\{n\}', String\(event\.plusOnesRequired\)\)/)
})

console.log(`\n${passed} passed`)
