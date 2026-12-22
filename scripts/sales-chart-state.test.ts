// BUG-2612-052 - self-tests for src/lib/sales-chart-state.ts and the Sales
// page's phone layout. Run: npx tsx scripts/sales-chart-state.test.ts
// Fails on origin/qa: the helper did not exist, the page drew a bar for a
// ₹0 timeline and had no stacked phone cards.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { revenueChartState } from '../src/lib/sales-chart-state'
import en from '../src/lib/i18n/dictionaries/en'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('₹0 online, money due at entry -> empty state with the due amount', () => {
  assert.deepEqual(revenueChartState([{ revenue: 0 }], 400), { kind: 'no-online', dueAtEntry: 400 })
  assert.deepEqual(revenueChartState([], 400), { kind: 'no-online', dueAtEntry: 400 })
})

test('nothing at all -> no-sales (existing copy)', () => {
  assert.deepEqual(revenueChartState([], 0), { kind: 'no-sales' })
  assert.deepEqual(revenueChartState([{ revenue: 0 }, { revenue: 0 }], 0), { kind: 'no-sales' })
})

test('any online revenue -> bars', () => {
  assert.deepEqual(revenueChartState([{ revenue: 0 }, { revenue: 250 }], 0), { kind: 'bars' })
  assert.deepEqual(revenueChartState([{ revenue: 1 }], 900), { kind: 'bars' })
})

test('empty-state copy carries the due amount', () => {
  assert.match(en.organiserDashboard.sales.noOnlineRevenueYet, /^No online revenue yet — \{due\} due at entry$/)
})

test('Sales page uses the helper and renders stacked phone cards', () => {
  const src = readFileSync('src/app/dashboard/organiser/sales/page.tsx', 'utf8')
  assert.match(src, /revenueChartState\(/)
  assert.match(src, /data-testid="sales-by-event-card"/)
  assert.match(src, /max-width: 479px/)
})

console.log(`\n${passed} passed.`)
