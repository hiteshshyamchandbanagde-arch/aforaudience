// Batch 3 item 8 (24 Dec) - most iPhone pushes lost: the web.push.apple.com
// row failed with no HTTP status (connection failure, likely Node's 250 ms
// per-address connect limit). Regression shape: on origin/qa
// src/lib/push-send.ts does not exist and push.ts passes no agent/timeout and
// never retries, so this fails; on the branch it passes.
//   npx tsx scripts/push-send.test.ts
import assert from 'node:assert/strict'
import https from 'node:https'
import { readFileSync } from 'node:fs'
import { sendWithRetry, pushAgent, PUSH_TIMEOUT_MS, PUSH_AGENT_OPTIONS, errorCode, pushHost, type SendFn } from '../src/lib/push-send'

let passed = 0
async function test(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const apple = { id: 's-apple', endpoint: 'https://web.push.apple.com/QSECRET-TOKEN', p256dh: 'P', auth: 'A' }
const google = { id: 's-google', endpoint: 'https://fcm.googleapis.com/fcm/send/SECRET', p256dh: 'P2', auth: 'A2' }

function connErr() {
  const inner1 = Object.assign(new Error('connect ETIMEDOUT 17.0.0.1:443'), { code: 'ETIMEDOUT' })
  const inner2 = Object.assign(new Error('connect ENETUNREACH ::1:443'), { code: 'ENETUNREACH' })
  return new AggregateError([inner1, inner2], '') // empty message, as in the QA logs
}
function httpErr(statusCode: number) {
  return Object.assign(new Error('Received unexpected response code'), { name: 'WebPushError', statusCode })
}

async function main() {
  await test('passes one shared keep-alive agent (2.5 s per address) and a 10 s timeout', async () => {
    assert.ok(pushAgent instanceof https.Agent)
    assert.equal(PUSH_AGENT_OPTIONS.keepAlive, true)
    assert.equal(PUSH_AGENT_OPTIONS.autoSelectFamilyAttemptTimeout, 2500)
    assert.equal(PUSH_TIMEOUT_MS, 10000)
    const seen: Record<string, unknown>[] = []
    const send: SendFn = async (_s, _b, o) => { seen.push(o) }
    const r = await sendWithRetry(send, apple, 'body', { urgency: 'high', TTL: 3600 })
    assert.deepEqual(r, { ok: true })
    assert.equal(seen.length, 1)
    assert.equal(seen[0].agent, pushAgent)
    assert.equal(seen[0].timeout, 10000)
    assert.equal(seen[0].urgency, 'high')
    assert.equal(seen[0].TTL, 3600)
  })

  await test('a connection error is retried once, then succeeds', async () => {
    let calls = 0
    const send: SendFn = async () => { calls++; if (calls === 1) throw connErr() }
    const r = await sendWithRetry(send, apple, 'b', {}, () => assert.fail('no log on success'))
    assert.equal(calls, 2)
    assert.deepEqual(r, { ok: true })
  })

  await test('a connection error twice: tried twice, logged with its code and host only', async () => {
    let calls = 0
    const logs: [string, Record<string, unknown>][] = []
    const send: SendFn = async () => { calls++; throw connErr() }
    const r = await sendWithRetry(send, apple, 'b', {}, (l, d) => logs.push([l, d]))
    assert.equal(calls, 2)
    assert.equal(r.ok, false)
    assert.equal(!r.ok && r.statusCode, 'ETIMEDOUT')
    assert.equal(logs.length, 1)
    const d = logs[0][1]
    assert.equal(d.host, 'web.push.apple.com')
    assert.equal(d.name, 'AggregateError')
    assert.deepEqual(d.errors, ['ETIMEDOUT', 'ENETUNREACH'])
    assert.equal(d.retried, true)
    const text = JSON.stringify(logs)
    assert.ok(!text.includes('SECRET'), 'never logs the full endpoint')
    assert.ok(!text.includes('"P"') && !text.includes('"A"'), 'never logs keys')
  })

  await test('HTTP 403 is not retried and keeps its status code', async () => {
    let calls = 0
    const send: SendFn = async () => { calls++; throw httpErr(403) }
    const r = await sendWithRetry(send, apple, 'b', {}, () => {})
    assert.equal(calls, 1)
    assert.equal(!r.ok && r.statusCode, 403)
  })

  await test('HTTP 410 is not retried and not logged (push.ts removes the row)', async () => {
    let calls = 0
    const send: SendFn = async () => { calls++; throw httpErr(410) }
    const r = await sendWithRetry(send, apple, 'b', {}, () => assert.fail('410 is not logged'))
    assert.equal(calls, 1)
    assert.equal(!r.ok && r.statusCode, 410)
  })

  await test('one bad device does not stop the second one', async () => {
    const sent: string[] = []
    const send: SendFn = async (s) => {
      if (s.endpoint.includes('apple')) throw connErr()
      sent.push(s.endpoint)
    }
    const rs = await Promise.all([apple, google].map((s) => sendWithRetry(send, s, 'b', {}, () => {})))
    assert.equal(rs[0].ok, false)
    assert.deepEqual(rs[1], { ok: true })
    assert.deepEqual(sent, [google.endpoint])
  })

  await test('errorCode: status, own code, AggregateError inner code, name, fallback', () => {
    assert.equal(errorCode(httpErr(500)), 500)
    assert.equal(errorCode(Object.assign(new Error('x'), { code: 'ECONNRESET' })), 'ECONNRESET')
    assert.equal(errorCode(connErr()), 'ETIMEDOUT')
    assert.equal(errorCode(new AggregateError([], '')), 'AggregateError')
    assert.equal(errorCode(new Error('Socket timeout')), 'error')
    assert.equal(pushHost('not a url'), 'invalid-endpoint')
  })

  await test('push.ts sends through sendWithRetry and keeps the 404/410 clean-up', () => {
    const src = readFileSync('src/lib/push.ts', 'utf8')
    assert.match(src, /sendWithRetry\(webpush\.sendNotification/)
    assert.match(src, /statusCode === 404 \|\| r\.statusCode === 410/)
    assert.match(src, /pushSubscription\s*\.delete/)
  })

  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
