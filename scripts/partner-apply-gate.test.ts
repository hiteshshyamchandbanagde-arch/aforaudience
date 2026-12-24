// 24 Dec 2026 - profile Apply waits for /api/users/me before the phone check
// (src/lib/partner-apply-gate.ts + src/app/profile/page.tsx). On origin/qa a
// tap before the load read the initial "no phone" state and showed a
// verified user the phone step. Fails on origin/qa: the module and wiring
// do not exist there.
//   npx tsx scripts/partner-apply-gate.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createLoadGate, partnerApplyDecision } from '../src/lib/partner-apply-gate'

let passed = 0
const pending: Promise<void>[] = []
function test(name: string, fn: () => void | Promise<void>) {
  pending.push(Promise.resolve(fn()).then(() => { passed++; console.log(`ok - ${name}`) }))
}
const page = readFileSync(new URL('../src/app/profile/page.tsx', import.meta.url), 'utf8')

test('verified phone -> apply; never the phone step', () => {
  assert.equal(partnerApplyDecision({ phone: '+919800000000', isVerified: true }), 'go')
})
test('no phone, unverified phone, blank phone -> phone step (rule not weakened)', () => {
  assert.equal(partnerApplyDecision({ phone: null, isVerified: false }), 'step')
  assert.equal(partnerApplyDecision({ phone: '+919800000000', isVerified: false }), 'step')
  assert.equal(partnerApplyDecision({ phone: '  ', isVerified: true }), 'step')
})
test('load failed (null) -> the server decides', () => {
  assert.equal(partnerApplyDecision(null), 'go')
})
test('load gate: waits until resolved, first value wins', async () => {
  const g = createLoadGate<number>()
  let seen: number | null = null
  const p = g.promise.then((v) => { seen = v })
  await Promise.resolve()
  assert.equal(seen, null)
  assert.equal(g.settled, false)
  g.resolve(1)
  g.resolve(2)
  await p
  assert.equal(seen, 1)
  assert.equal(g.settled, true)
})
test('profile page: no synchronous phone check before the load; all three Apply paths wait', () => {
  assert.doesNotMatch(page, /partnerPhoneOk\(\)/)
  assert.match(page, /await meGateRef\.current\.promise/)
  for (const kind of ['organiser', 'venue', 'artist']) {
    assert.match(page, new RegExp(`if \\(!opts\\?\\.phoneJustAdded && \\(await phoneStepNeeded\\('${kind}'\\)\\)\\) return`))
  }
})
test('profile page: the first /api/users/me load always settles the gate (ok, failed or thrown)', () => {
  // settled by /api/users/me alone (not the slower status/feedback reads)
  assert.match(page, /const mePart = fetch\('\/api\/users\/me'\)/)
  assert.match(page, /\.catch\(\(\) => \{\}\)\s*\.finally\(\(\) => \{[\s\S]{0,300}meGateRef\.current\.resolve\(phoneFactsRef\.current\)/)
  assert.doesNotMatch(page, /Promise\.all\(\[\s*fetch\('\/api\/users\/me'\)/)
  assert.match(page, /phoneFactsRef\.current = \{ phone: d\.user\?\.phone \|\| null, isVerified: d\.user\?\.isVerified === true \}/)
})
test('profile page: the step waits for the public smsOn flag too (save box vs unavailable)', () => {
  assert.match(page, /await smsGateRef\.current\.promise/)
  assert.match(page, /\.finally\(\(\) => smsGateRef\.current\.resolve\(true\)\)/)
})
test('profile page: the server refusal still opens the phone step', () => {
  assert.match(page, /if \(phoneRefusal\(res\.status, data, 'organiser'\)\) return/)
  assert.match(page, /if \(phoneRefusal\(res\.status, data, 'venue'\)\) return/)
  assert.match(page, /if \(phoneRefusal\(res\.status, data, 'artist'\)\) return/)
})

Promise.all(pending).then(() => console.log(`\n${passed} passed`), (e) => { console.error(e); process.exit(1) })
