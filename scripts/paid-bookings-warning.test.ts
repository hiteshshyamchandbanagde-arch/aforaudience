// QA walkthrough 30 Nov 2026 (Hitesh) - the Admin "Enable paid bookings"
// warning said only "Needs Razorpay live keys + GST/compliance sign-off",
// not that switching it on collects ticket money into AFA's own Razorpay
// account (the collect-and-payout model the CA rated high risk).
// Regression shape: on origin/qa the warning does not mention AFA's
// account, so this fails; on the branch it passes.
//
//   npx tsx scripts/paid-bookings-warning.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('paid bookings warning says where the money goes and to keep it off', () => {
  const src = readFileSync('src/app/dashboard/admin/settings/page.tsx', 'utf8')
  const at = src.indexOf('data-afa-paid-bookings-warning')
  const block = src.slice(at, src.indexOf('</p>', at))
  assert.match(block, /collected into AFA's own Razorpay account/)
  assert.match(block, /keep this OFF until the Razorpay Technology Partner setup/)
  assert.match(block, /Razorpay live keys \+ GST\/compliance sign-off/)
})

console.log(`\n${passed} passed`)
