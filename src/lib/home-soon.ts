// B9-6 (23 Dec 2026) - the home "Happening soon" eyebrow. "This week" only
// when every show listed is within 7 days; otherwise "Coming up" (a show on
// 30 January was listed under "This week"). Pure, tested in
// scripts/home-soon.test.ts.

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export function soonEyebrowKind(dates: (Date | string)[], now: Date = new Date()): 'thisWeek' | 'comingUp' {
  if (dates.length === 0) return 'comingUp'
  const limit = now.getTime() + WEEK_MS
  return dates.every((d) => new Date(d).getTime() <= limit) ? 'thisWeek' : 'comingUp'
}
