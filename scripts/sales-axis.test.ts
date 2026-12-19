// GEN-2612-006 - self-tests for src/lib/sales-axis.ts (organiser Sales
// chart x-axis: short horizontal dates, fewer ticks).
//
//   npx tsx scripts/sales-axis.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { axisDateLabel, axisTickStep, showAxisLabel, AXIS_MAX_TICKS } from '../src/lib/sales-axis'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('day key → "15 Dec" (no year, no day shift)', () => {
  assert.equal(axisDateLabel('2026-12-15'), '15 Dec')
  assert.equal(axisDateLabel('2026-01-01'), '1 Jan')
  assert.equal(axisDateLabel('2026-12-31'), '31 Dec')
})

test('month key → short month + year', () => {
  assert.match(axisDateLabel('2026-12'), /^Dec 2026$/)
})

test('unknown key passes through', () => {
  assert.equal(axisDateLabel('W51'), 'W51')
})

test('tick step keeps labels ≤ max', () => {
  assert.equal(axisTickStep(0), 1)
  assert.equal(axisTickStep(AXIS_MAX_TICKS), 1)
  assert.equal(axisTickStep(7), 2)
  assert.equal(axisTickStep(30), 5)
  for (const n of [1, 5, 6, 7, 12, 13, 30, 31, 90, 365]) {
    const shown = Array.from({ length: n }, (_, i) => i).filter((i) => showAxisLabel(i, n)).length
    assert.ok(shown <= AXIS_MAX_TICKS, `${n} bars → ${shown} labels`)
    assert.ok(shown >= 1)
  }
})

test('organiser Sales pages no longer rotate axis labels', () => {
  for (const p of ['src/app/dashboard/organiser/sales/page.tsx', 'src/app/dashboard/organiser/events/[id]/sales/page.tsx']) {
    const src = readFileSync(p, 'utf8')
    assert.ok(!src.includes('vertical-rl'), `${p} still uses writingMode vertical-rl`)
    assert.ok(src.includes('axisDateLabel'), `${p} does not use axisDateLabel`)
  }
})

console.log(`\n${passed} passed`)
