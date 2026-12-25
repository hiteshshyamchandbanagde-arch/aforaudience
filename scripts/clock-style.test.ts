// One clock style (batch 4 D item 3, owner 25 Dec 2026): every time a person
// reads is am/pm in India time ("9:00 pm"), never a raw "21:00". Stored
// values, APIs and sums keep "21:00".
//
// Part 1: the shared formatter (src/lib/format-date.ts), boundaries included.
// Part 2: a scan of src that fails when a page, email, PDF or push prints an
//         event's startTime / endTime directly again.
//
// Regression shape: on origin/qa formatClock / formatTimeRange do not exist
// and 15+ places print the raw time, so this fails; on the branch it passes.
//
//   npx tsx scripts/clock-style.test.ts
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { formatClock, formatDate, formatTime, formatTimeRange } from '../src/lib/format-date'
import { formatEventTimeRange } from '../src/lib/eventTime'

let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`not ok - ${name}`)
    console.error(err)
  }
}

test('formatClock: boundaries', () => {
  assert.equal(formatClock('00:00'), '12:00 am')
  assert.equal(formatClock('00:05'), '12:05 am')
  assert.equal(formatClock('09:00'), '9:00 am')
  assert.equal(formatClock('11:59'), '11:59 am')
  assert.equal(formatClock('12:00'), '12:00 pm')
  assert.equal(formatClock('12:30'), '12:30 pm')
  assert.equal(formatClock('21:00'), '9:00 pm')
  assert.equal(formatClock('23:59'), '11:59 pm')
  assert.equal(formatClock('21:00:00'), '9:00 pm', 'seconds are dropped')
  assert.equal(formatClock(''), '')
  assert.equal(formatClock(null), '')
  assert.equal(formatClock('soon'), 'soon', 'not a time: unchanged')
  assert.equal(formatClock('25:00'), '25:00', 'not a time: unchanged')
})

test('ranges, and an end after midnight', () => {
  assert.equal(formatTimeRange('18:30', '21:00'), '6:30 pm – 9:00 pm')
  assert.equal(formatTimeRange('21:00', '00:30'), '9:00 pm – 12:30 am (next day)')
  assert.equal(formatTimeRange('21:00', '21:00'), '9:00 pm – 9:00 pm (next day)', 'a full 24 hours')
  assert.equal(formatTimeRange('21:00', '00:30', 'अगले दिन'), '9:00 pm – 12:30 am (अगले दिन)')
  assert.equal(formatEventTimeRange('18:30', '21:00'), '6:30 pm – 9:00 pm')
})

test('instants: India time, one plain space, the same in every language', () => {
  const nine = new Date('2026-10-04T15:30:00Z') // 9:00 pm India time
  const midnight = new Date('2026-10-04T18:30:00Z') // 12:00 am India time
  const noon = new Date('2026-10-04T06:30:00Z')
  assert.equal(formatTime(nine), '9:00 pm')
  assert.equal(formatTime(midnight), '12:00 am')
  assert.equal(formatTime(noon), '12:00 pm')
  assert.equal(formatTime(undefined), '')
  for (const l of ['en', 'hi', 'mr', 'te', 'ta', 'kn', 'ml', 'gu', 'bn', 'de', 'fr', 'es']) {
    assert.equal(formatDate(nine, 'time', l), '9:00 pm', l)
    assert.equal(formatDate(midnight, 'time', l), '12:00 am', l)
    assert.ok(formatDate(nine, 'dateTime', l).endsWith(', 9:00 pm'), l)
  }
  assert.equal(formatDate(nine, 'dateTime'), '4 Oct 2026, 9:00 pm')
})

// ---------------------------------------------------------------------------
// Part 2 - no raw time printed. A "print" is an event time put into text:
// JSX `{x.startTime}` (not an input's value=), or a template `${x.startTime}`.
// Files and lines that only compute (parse "HH:MM", build an instant) are
// listed below with the reason; nothing else may print one.
// ---------------------------------------------------------------------------
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

const FIELD = '(?:startTime|endTime|eventStartTime|eventEndTime|stopStartTime|stopEndTime|newStartTime|newEndTime)'
const JSX_PRINT = new RegExp(`(^|[^=])\\{\\s*[\\w.?!\\[\\]]*\\b${FIELD}\\s*\\}`)
const REPLACE_PRINT = new RegExp(`replace\\(['"]\\{\\w+\\}['"],\\s*[\\w.?!]*\\b${FIELD}\\s*\\)`)
const TEMPLATE_PRINT = new RegExp(`\\$\\{\\s*[\\w.?!\\[\\]]*\\b${FIELD}\\s*\\}`)

/** A line that only computes with the stored "HH:MM" (an ISO string, a key, a parse). */
function computesOnly(line: string): boolean {
  return (
    /&& \{ \w+ \}\)|\{ \w+ \},?$/.test(line.trim()) ||
    /T\$\{[^}]*\}|\$\{[^}]*\}:00|\$\{[^}]*\}T|`\$\{[^}]*\}-\$\{|\+05:30|new Date\(|Date\.UTC|key=|value=|:\s*`\$\{[^}]*(date|Date)/.test(line) ||
    /\b(sort|localeCompare|compare|split|parse|isNight|istInstant|istEnd|toMinutes|minutesOf)\b/.test(line)
  )
}

test('no page, email, PDF or push prints a raw event time', () => {
  const bad: string[] = []
  for (const file of walk('src')) {
    if (file.includes('/i18n/dictionaries/')) continue
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      const t = line.trim()
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return
      if (!(JSX_PRINT.test(line) || TEMPLATE_PRINT.test(line) || REPLACE_PRINT.test(line))) return
      if (computesOnly(line)) return
      // A dictionary label ("Start time") is not a time.
      if (/\{\s*(o|f|d|t|tr|c|a|copy|labels?)\.(startTime|endTime)\s*\}/.test(line)) return
      bad.push(`${file}:${i + 1}: ${t.slice(0, 140)}`)
    })
  }
  assert.deepEqual(bad, [], `raw times printed:\n${bad.join('\n')}`)
})

test('no 24-hour clock text is built anywhere (Intl hour12: false, hourCycle h23)', () => {
  const bad: string[] = []
  for (const file of walk('src')) {
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/hour12:\s*false|hourCycle:\s*['"]h2[34]/.test(line)) bad.push(`${file}:${i + 1}`)
    })
  }
  assert.deepEqual(bad, [])
})

test('every type="time" field shows the chosen time in am/pm under it', () => {
  const bad: string[] = []
  for (const file of walk('src')) {
    if (!file.endsWith('.tsx') || file.endsWith('TimeAmPmHint.tsx')) continue
    const s = readFileSync(file, 'utf8')
    const fields = (s.match(/type="time"/g) ?? []).length
    const hints = (s.match(/<TimeAmPmHint /g) ?? []).length
    if (fields !== hints) bad.push(`${file}: ${fields} time field(s), ${hints} am/pm hint(s)`)
  }
  assert.deepEqual(bad, [])
})

if (failed) {
  console.error(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
