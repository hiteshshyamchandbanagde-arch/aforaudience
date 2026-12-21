// GEN-2612-012 - one structured log line per push send (label, recipient,
// sent count, failure codes, dead subscriptions removed) so delivery can be
// proven from Vercel logs. Regression shape: on origin/qa src/lib/push-log.ts
// does not exist and push.ts logs nothing on success, so this fails; on the
// branch it passes.
//
//   npx tsx scripts/push-log.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pushDeliveryLog } from '../src/lib/push-log'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('all sent', () => {
  assert.deepEqual(pushDeliveryLog({ label: 'Note approved', userId: 'u1', subscriptions: 2, results: [{ ok: true }, { ok: true }] }), {
    tag: 'push-delivery', label: 'Note approved', userId: 'u1', subscriptions: 2, sent: 2, failed: 0, failureCodes: [], removed: 0,
  })
})

test('mixed: a dead subscription removed, a 500 kept, an unknown error', () => {
  const log = pushDeliveryLog({
    label: 'Booking cancelled',
    userId: 'u2',
    subscriptions: 4,
    results: [{ ok: true }, { ok: false, statusCode: 410, removed: true }, { ok: false, statusCode: 500 }, { ok: false, statusCode: null }],
  })
  assert.equal(log.sent, 1)
  assert.equal(log.failed, 3)
  assert.deepEqual(log.failureCodes, [410, 500, 'error'])
  assert.equal(log.removed, 1)
})

test('no subscriptions: still one line, nothing sent', () => {
  const log = pushDeliveryLog({ label: 'x', userId: 'u3', subscriptions: 0, results: [] })
  assert.equal(log.sent, 0)
  assert.equal(log.subscriptions, 0)
})

test('the line carries no PII beyond the user id (no endpoint, no body)', () => {
  const keys = Object.keys(pushDeliveryLog({ label: 'x', userId: 'u', subscriptions: 1, results: [{ ok: true }] })).sort()
  assert.deepEqual(keys, ['failed', 'failureCodes', 'label', 'removed', 'sent', 'subscriptions', 'tag', 'userId'])
})

test('sendPushToUser logs one line per send, including the no-subscription case', () => {
  const src = readFileSync('src/lib/push.ts', 'utf8')
  assert.equal((src.match(/console\.log\(JSON\.stringify\(pushDeliveryLog\(/g) || []).length, 2)
})

console.log(`\n${passed} passed`)
