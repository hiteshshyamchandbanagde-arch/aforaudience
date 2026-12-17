// S1b-a (Hitesh, 9 Nov) - self-tests for the launch wave switches W1-W4 in
// src/lib/launch-waves.ts. Regression shape: on origin/qa this module does
// not exist (no wave gates), so this fails; on the branch it passes.
//
//   npx tsx scripts/launch-waves.test.ts
import assert from 'node:assert/strict'
import {
  WAVES,
  WAVE_CLOSED,
  WAVE_FLAG,
  WaveClosedError,
  isAdminRole,
  isWaveOpen,
  launchWaveHint,
  DIRECT_BOOKINGS_WAVE,
  isPaidPerformance,
  isPaidVenueBooking,
  waveBlock,
  type LaunchWaveFlags,
} from '../src/lib/launch-waves'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ALL_OFF: LaunchWaveFlags = {
  waveDiscoveryOpen: false,
  waveOnboardingOpen: false,
  waveTicketsOpen: false,
  waveDirectBookingsOpen: false,
}
const ALL_ON: LaunchWaveFlags = {
  waveDiscoveryOpen: true,
  waveOnboardingOpen: true,
  waveTicketsOpen: true,
  waveDirectBookingsOpen: true,
}

test('flag-key map matches the PlatformSettings columns', () => {
  assert.deepEqual(WAVE_FLAG, {
    W1: 'waveDiscoveryOpen',
    W2: 'waveOnboardingOpen',
    W3: 'waveTicketsOpen',
    W4: 'waveDirectBookingsOpen',
  })
  assert.deepEqual([...WAVES], ['W1', 'W2', 'W3', 'W4'])
})

for (const wave of WAVES) {
  test(`${wave} open only when its own flag is exactly true`, () => {
    assert.equal(isWaveOpen(ALL_ON, wave), true)
    assert.equal(isWaveOpen(ALL_OFF, wave), false)
    assert.equal(isWaveOpen({ ...ALL_OFF, [WAVE_FLAG[wave]]: true }, wave), true)
    assert.equal(isWaveOpen({ ...ALL_ON, [WAVE_FLAG[wave]]: false }, wave), false)
    assert.equal(isWaveOpen(null, wave), false)
    assert.equal(isWaveOpen(undefined, wave), false)
    assert.equal(isWaveOpen({}, wave), false)
  })

  test(`${wave} closed + non-admin: 403 WAVE_CLOSED naming the wave`, () => {
    const r = waveBlock(wave, false, false)
    assert.ok(r)
    assert.equal(r.status, 403)
    assert.equal(r.body.code, WAVE_CLOSED)
    assert.equal(r.body.wave, wave)
    assert.ok(r.body.error.length > 10)
  })

  test(`${wave} closed + admin: bypass`, () => {
    assert.equal(waveBlock(wave, false, true), null)
  })

  test(`${wave} open: never blocked`, () => {
    assert.equal(waveBlock(wave, true, false), null)
    assert.equal(waveBlock(wave, true, true), null)
  })

  test(`${wave} WaveClosedError carries code + wave`, () => {
    const e = new WaveClosedError(wave)
    assert.equal(e.code, 'WAVE_CLOSED')
    assert.equal(e.wave, wave)
    assert.ok(e instanceof Error)
  })
}

test('each wave has its own message', () => {
  const msgs = new Set(WAVES.map((w) => waveBlock(w, false, false)!.body.error))
  assert.equal(msgs.size, 4)
})

test('read hint: four booleans, only-true counts as open', () => {
  assert.deepEqual(launchWaveHint(ALL_ON), { W1: true, W2: true, W3: true, W4: true })
  assert.deepEqual(launchWaveHint(ALL_OFF), { W1: false, W2: false, W3: false, W4: false })
  assert.deepEqual(launchWaveHint(null), { W1: false, W2: false, W3: false, W4: false })
  assert.deepEqual(
    launchWaveHint({ ...ALL_OFF, waveTicketsOpen: true }),
    { W1: false, W2: false, W3: true, W4: false }
  )
})

test('admin role check is exact', () => {
  assert.equal(isAdminRole('ADMIN'), true)
  for (const r of ['ORGANISER', 'AUDIENCE', 'ARTIST', 'VENUE_OWNER', 'admin', undefined, null]) {
    assert.equal(isAdminRole(r), false)
  }
})

// 30 Nov 2026 (Hitesh, QA walkthrough) - W4 retired. Paid direct bookings
// follow W2, so W1+W2 alone let an organiser book a priced venue and offer
// a paid / buy-in artist slot. Regression: on origin/qa DIRECT_BOOKINGS_WAVE
// does not exist and paid bookings were gated on W4, so this fails there.
test('paid direct bookings are gated by W2 (W4 retired)', () => {
  assert.equal(DIRECT_BOOKINGS_WAVE, 'W2')
  const w1w2Only = { ...ALL_OFF, waveDiscoveryOpen: true, waveOnboardingOpen: true }
  assert.equal(isWaveOpen(w1w2Only, DIRECT_BOOKINGS_WAVE), true)
  assert.equal(waveBlock(DIRECT_BOOKINGS_WAVE, isWaveOpen(w1w2Only, DIRECT_BOOKINGS_WAVE), false), null)
  // W2 closed still refuses a non-admin, and names W2 (not W4).
  const refused = waveBlock(DIRECT_BOOKINGS_WAVE, isWaveOpen(ALL_OFF, DIRECT_BOOKINGS_WAVE), false)
  assert.equal(refused?.status, 403)
  assert.equal(refused?.body.wave, 'W2')
})

test('paid venue booking: amount > 0 is paid, 0 / junk is not', () => {
  assert.equal(isPaidVenueBooking(1), true)
  assert.equal(isPaidVenueBooking(500000), true)
  assert.equal(isPaidVenueBooking('2500'), true)
  assert.equal(isPaidVenueBooking(0), false)
  assert.equal(isPaidVenueBooking(-5), false)
  assert.equal(isPaidVenueBooking(undefined), false)
  assert.equal(isPaidVenueBooking(null), false)
  assert.equal(isPaidVenueBooking('abc'), false)
})

test('paid performance: PAID / BUY_IN are paid, FREE is not', () => {
  assert.equal(isPaidPerformance('PAID'), true)
  assert.equal(isPaidPerformance('BUY_IN'), true)
  assert.equal(isPaidPerformance('FREE'), false)
  assert.equal(isPaidPerformance(undefined), false)
  assert.equal(isPaidPerformance('paid'), false)
})

console.log(`\n${passed} passed`)
