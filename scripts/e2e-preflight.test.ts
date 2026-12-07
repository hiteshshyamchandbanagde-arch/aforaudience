// e2e hardening (12 Nov) - self-tests for the QA launch-wave pre-flight
// message, e2e/helpers/launch-waves-preflight.ts, which e2e/global-setup.ts
// throws before any spec runs. Regression shape: on origin/qa the helper does
// not exist, so this fails; on test/e2e-hardening it passes. Never touches
// the QA waves.
//
//   npx tsx scripts/e2e-preflight.test.ts
import assert from 'node:assert/strict'
import { closedWaves, launchWavesPreflightMessage } from '../e2e/helpers/launch-waves-preflight'
import { paidBookingsPreflightMessage } from '../e2e/helpers/paid-bookings-preflight'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ALL_OPEN = { W1: true, W2: true, W3: true, W4: true }

// 30 Nov 2026 - W4 retired (paid direct bookings follow W2). Regression: on
// origin/qa W4 OFF stopped the whole nightly run; now it must not.
test('W4 off alone: no message (W4 is retired, QA may mirror prod)', () => {
  assert.equal(launchWavesPreflightMessage({ ...ALL_OPEN, W4: false }), null)
  assert.deepEqual(closedWaves({ ...ALL_OPEN, W4: false }), [])
})

test('W1-W3 open: no message', () => {
  assert.equal(launchWavesPreflightMessage(ALL_OPEN), null)
  assert.deepEqual(closedWaves(ALL_OPEN), [])
})

test('W1 off (the 11 Nov case): the message names W1 and its column, and how to fix it', () => {
  assert.equal(
    launchWavesPreflightMessage({ ...ALL_OPEN, W1: false }),
    'QA pre-flight: launch wave W1 (waveDiscoveryOpen) is OFF on QA. The suite expects waves W1-W3 open. ' +
      'Turn it back on in Admin → Settings → Launch waves, then re-run.'
  )
})

test('each wave alone off is named, and only it', () => {
  const fields: Record<string, string> = {
    W1: 'waveDiscoveryOpen',
    W2: 'waveOnboardingOpen',
    W3: 'waveTicketsOpen',
  }
  for (const [key, field] of Object.entries(fields)) {
    const msg = launchWavesPreflightMessage({ ...ALL_OPEN, [key]: false })
    assert.ok(msg, `${key} off gives a message`)
    assert.ok(msg!.includes(`launch wave ${key} (${field}) is OFF`), msg!)
    for (const other of Object.keys(fields).filter((k) => k !== key)) {
      assert.ok(!msg!.includes(`${other} (`), `${key} off does not name ${other}: ${msg}`)
    }
  }
})

test('two off: both named in one message, plural wording', () => {
  const msg = launchWavesPreflightMessage({ ...ALL_OPEN, W2: false, W3: false })
  assert.equal(
    msg,
    'QA pre-flight: launch waves W2 (waveOnboardingOpen), W3 (waveTicketsOpen) are OFF on QA. ' +
      'The suite expects waves W1-W3 open. Turn them back on in Admin → Settings → Launch waves, then re-run.'
  )
})

test('missing or non-boolean values count as closed (fail safe)', () => {
  assert.deepEqual(closedWaves({ W1: true, W2: 'true', W3: 1 }), [
    'W2 (waveOnboardingOpen)',
    'W3 (waveTicketsOpen)',
  ])
  assert.equal(closedWaves(null).length, 3)
  assert.equal(closedWaves('oops').length, 3)
  assert.equal(closedWaves({}).length, 3)
})

// 5 Dec 2026 - Paid bookings pre-flight (test/e2e-paid-off). QA mirrors prod:
// Paid bookings OFF. Regression shape: on origin/qa the helper does not
// exist, so this file fails to load; on the branch it passes.
test('Paid bookings OFF: no message', () => {
  assert.equal(paidBookingsPreflightMessage({ paidBookingsEnabled: false }), null)
})

test('Paid bookings ON: one plain message saying how to fix it', () => {
  assert.equal(
    paidBookingsPreflightMessage({ paidBookingsEnabled: true }),
    'QA pre-flight: Paid bookings is ON on QA. The suite expects it OFF (QA mirrors prod, decision 1 Dec 2026). ' +
      'Turn it off in Admin → Settings → Paid bookings, then re-run.'
  )
})

test('Paid bookings unreadable (missing, non-boolean, not an object): fails safe with a message', () => {
  for (const body of [{}, null, 'oops', { paidBookingsEnabled: 'false' }, { paidBookingsEnabled: 0 }]) {
    const msg = paidBookingsPreflightMessage(body)
    assert.ok(msg && msg.startsWith('QA pre-flight: could not tell whether Paid bookings is ON or OFF'), `${JSON.stringify(body)}: ${msg}`)
  }
})

console.log(`\n${passed} passed`)
