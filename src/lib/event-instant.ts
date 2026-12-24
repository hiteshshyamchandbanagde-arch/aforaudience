import { istDayKey } from './format-date'

// FIX-1 (24 Dec 2026) - the one place Event.date + "HH:MM" becomes a real
// instant. The time is read in India time: Event.date's India-time day plus
// the clock time at +05:30. The old copies used setHours(), i.e. the time
// zone of the machine, so on Vercel (UTC) a 18:00 show became 18:00Z
// (11:30 PM in India) and every cutoff ran 5.5 h late.
//
// Event.date is stored as UTC midnight of the chosen day (the create/edit
// forms send "YYYY-MM-DD"); older seeded rows carry a time of day
// (~01:45Z, 13:00Z). istDayKey gives the intended India day for all of
// them. Pure (no server imports): safe in Client Components and tsx tests.

const HHMM = /^(\d{1,2}):(\d{2})$/
const DAY_MS = 24 * 60 * 60 * 1000

function minutesOf(hhmm: string | null | undefined): number | null {
  const m = HHMM.exec(String(hhmm ?? '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/**
 * The instant `hhmm` ("19:00") on Event.date's India-time day. A missing
 * or malformed time uses `fallback` (default "23:59", the end of the day).
 */
export function istInstant(date: Date | string | number, hhmm: string | null | undefined, fallback = '23:59'): Date {
  const m = HHMM.exec(String(hhmm ?? '').trim())
  const time = m ? `${m[1].padStart(2, '0')}:${m[2]}` : fallback
  return new Date(`${istDayKey(date)}T${time}:00+05:30`)
}

/**
 * When the show ends. An endTime at or before startTime runs past
 * midnight (overnight shows), so it lands on the next India day.
 */
export function istEndInstant(date: Date | string | number, startTime: string | null | undefined, endTime: string | null | undefined): Date {
  const end = istInstant(date, endTime, '23:59')
  const s = minutesOf(startTime)
  const e = minutesOf(endTime)
  return s !== null && e !== null && e <= s ? new Date(end.getTime() + DAY_MS) : end
}
