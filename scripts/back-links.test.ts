// 25 Dec 2026 (admin Review / way back on iPhone, item 3) - every BackLink's
// label must match where it goes. On origin/qa admin Revenue, Users and
// Artists said "Back to Dashboard" but went to /dashboard/admin/feedback
// (left over from the pages merge), and the seat map's "Back to Venue"
// went to the venue's edit form. A new BackLink must be added here.
//   npx tsx scripts/back-links.test.ts
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const EXPECTED: Record<string, [href: string, label: string][]> = {
  'src/app/dashboard/admin/artists/page.tsx': [['"/dashboard/admin"', '"Back to Dashboard"']],
  'src/app/dashboard/admin/users/page.tsx': [['"/dashboard/admin"', '"Back to Dashboard"']],
  'src/app/dashboard/admin/revenue/page.tsx': [['"/dashboard/admin"', '"Back to Dashboard"']],
  'src/app/dashboard/organiser/page.tsx': [['"/"', '{o.backToHome}']],
  'src/app/dashboard/organiser/tours/[id]/page.tsx': [['"/dashboard/organiser/tours"', '{o.backToTours}']],
  'src/app/dashboard/organiser/tours/create/page.tsx': [['"/dashboard/organiser/tours"', '{o.backToTours}']],
  'src/app/dashboard/organiser/events/[id]/page.tsx': [['"/dashboard/organiser"', '{d.backToEvents}']],
  'src/app/dashboard/organiser/events/[id]/checkin/page.tsx': [['{`/dashboard/organiser/events/${eventId}`}', '{c.backToEvent}']],
  'src/app/dashboard/organiser/events/[id]/edit/page.tsx': [['{`/dashboard/organiser/events/${id}`}', '{ed.backToEvent}']],
  'src/app/dashboard/organiser/events/[id]/sales/page.tsx': [['{`/dashboard/organiser/events/${id}`}', '{s.backToEvent}']],
  'src/app/dashboard/organiser/events/[id]/lineup/page.tsx': [['{`/dashboard/organiser/events/${id}`}', '{l.backToEvent}']],
  'src/app/dashboard/venue/page.tsx': [['"/"', '{v.backToHome}']],
  'src/app/dashboard/venue/[id]/page.tsx': [['"/dashboard/venue"', '{v.backToVenues}']],
  'src/app/dashboard/venue/[id]/seat-map/page.tsx': [['{`/dashboard/venue/${id}`}', '"Back to Venue"']],
  'src/app/dashboard/venue/[id]/edit/page.tsx': [['{`/dashboard/venue/${id}`}', '{ve.backToVenue}']],
  'src/app/dashboard/venue/[id]/sales/page.tsx': [['{`/dashboard/venue/${id}`}', '{tr.venueDashboard.venueEdit.backToVenue}']],
}

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.tsx')) out.push(p)
  }
  return out
}

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const found: Record<string, [string, string][]> = {}
for (const f of walk('src')) {
  const s = readFileSync(f, 'utf8')
  for (const m of s.matchAll(/<BackLink\s+href=(\{`[^`]*`\}|"[^"]*"|\{[^}]*\})\s+label=("[^"]*"|\{[^}]*\})\s*\/>/g)) {
    ;(found[f.replace(/\\/g, '/')] ??= []).push([m[1], m[2]])
  }
}

test('every BackLink in the app is listed with its target and label', () => {
  assert.deepEqual(Object.keys(found).sort(), Object.keys(EXPECTED).sort())
  for (const [f, list] of Object.entries(EXPECTED)) assert.deepEqual(found[f], list, f)
})

test('"Back to Dashboard" on admin pages goes to the admin overview', () => {
  for (const [f, list] of Object.entries(found)) {
    for (const [href, label] of list) if (label.includes('Dashboard') && f.includes('/admin/')) assert.equal(href, '"/dashboard/admin"', f)
  }
})

test('no BackLink goes to a page other than its label names (Venue is the venue page, not its edit form)', () => {
  for (const list of Object.values(found)) for (const [href, label] of list) {
    if (/Venue"|backToVenue\}/.test(label)) assert.doesNotMatch(href, /\/edit/, label)
  }
})

console.log(`\n${passed} passed`)
