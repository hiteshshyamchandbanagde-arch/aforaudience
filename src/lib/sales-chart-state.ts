// BUG-2612-052 - organiser Sales, "Revenue over time". With ₹0 collected
// online (pay-at-entry only) the chart drew one lone bar with no axis or
// value. Now: no bars at all when nothing was collected online - an empty
// state that says what is due at entry instead. Pure, self-tested in
// scripts/sales-chart-state.test.ts. Totals logic is unchanged.

export type RevenueChartState =
  | { kind: 'no-sales' }
  | { kind: 'no-online'; dueAtEntry: number }
  | { kind: 'bars' }

export function revenueChartState(timeline: { revenue: number }[], dueAtEntry: number): RevenueChartState {
  const anyOnline = timeline.some((t) => t.revenue > 0)
  if (anyOnline) return { kind: 'bars' }
  if (dueAtEntry > 0) return { kind: 'no-online', dueAtEntry }
  return { kind: 'no-sales' }
}
