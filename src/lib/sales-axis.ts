import { dateLocale } from './format-date'

// GEN-2612-006 - x-axis of the organiser Sales bar charts: horizontal,
// short dates ("15 Dec"), and only every Nth bar labelled so labels never
// overlap at 390. Keys come from bucketKeyFor (YYYY-MM-DD or YYYY-MM);
// they are calendar keys already, so they are formatted as-is (UTC) and
// never shift a day.

/** Max labelled ticks on one chart. */
export const AXIS_MAX_TICKS = 6

/** "2026-12-15" → "15 Dec"; "2026-12" → "Dec 2026"; anything else unchanged. */
export function axisDateLabel(key: string, uiLocale?: string | null): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  const month = /^(\d{4})-(\d{2})$/.exec(key)
  if (!day && !month) return key
  const m = (day || month)!
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, day ? Number(m[3]) : 1))
  const opts: Intl.DateTimeFormatOptions = day
    ? { day: 'numeric', month: 'short', timeZone: 'UTC' }
    : { month: 'short', year: 'numeric', timeZone: 'UTC' }
  try {
    return new Intl.DateTimeFormat(dateLocale(uiLocale), opts).format(d)
  } catch {
    return new Intl.DateTimeFormat(dateLocale(null), opts).format(d)
  }
}

/** Label every `step`-th bar so at most AXIS_MAX_TICKS labels show. */
export function axisTickStep(count: number, maxTicks = AXIS_MAX_TICKS): number {
  if (count <= maxTicks) return 1
  return Math.ceil(count / maxTicks)
}

/** Whether bar `index` of `count` gets a label (first, every step-th). */
export function showAxisLabel(index: number, count: number, maxTicks = AXIS_MAX_TICKS): boolean {
  return index % axisTickStep(count, maxTicks) === 0
}
