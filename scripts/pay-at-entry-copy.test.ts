// BUG-2612-044 / BUG-2612-050 - public event page price copy on phone.
// Run: npx tsx scripts/pay-at-entry-copy.test.ts
// Fails on origin/qa: the helper and the headline/payOrganiserLine keys did
// not exist (the price was "₹200 · pay {organiser} at entry (cash/UPI)",
// truncated in the sticky bar), and the policy line said "AFA's".
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { payAtEntryCopy } from '../src/lib/pay-at-entry-copy'
import en from '../src/lib/i18n/dictionaries/en'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('headline is short and has no organiser name', () => {
  const c = payAtEntryCopy(en.payAtEntry, 200, 'Radhe Mausami Events')
  assert.equal(c.headline, '₹200 · Pay at entry')
  assert.equal(c.subline, 'Pay Radhe Mausami Events at the venue (cash/UPI)')
})

test('no organiser name -> generic venue line', () => {
  assert.equal(payAtEntryCopy(en.payAtEntry, 1500, '  ').subline, en.payAtEntry.payAtVenueLine)
  assert.equal(payAtEntryCopy(en.payAtEntry, 1500, null).headline, '₹1,500 · Pay at entry')
})

test('every locale has the new keys with placeholders intact', () => {
  for (const f of readdirSync('src/lib/i18n/dictionaries')) {
    const src = readFileSync(`src/lib/i18n/dictionaries/${f}`, 'utf8')
    const block = src.slice(src.indexOf('payAtEntry: {'))
    assert.match(block, /headline: ".*\{price\}.*"/, f)
    assert.match(block, /payOrganiserLine: ".*\{organiser\}.*"/, f)
  }
})

test('English refund policy line names AforAudience, not AFA', () => {
  assert.match(en.eventDetailPage.refundPolicyLinkText, /^AforAudience's refund and cancellation policy/)
})

test('event page uses the helper for the price', () => {
  const src = readFileSync('src/app/(public)/events/[id]/EventDetailClientPage.tsx', 'utf8')
  assert.match(src, /payAtEntryCopy\(tr\.payAtEntry/)
  assert.match(src, /data-afa-pay-organiser-line/)
})

console.log(`\n${passed} passed.`)
