// Self-tests for scripts/e2e-select.mjs + e2e/impact-map.json (smart e2e
// selection by risk tier, Hitesh 6 Dec 2026). Run with tsx:
//
//   npx tsx scripts/e2e-select.test.ts
//
// Picked up by the unit CI's "All TypeScript self-tests" loop.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { classify, expandGlob, HITESH, listRepoFiles, matchGlob } from './e2e-select.mjs'

type Label = { name: string; actor?: string }
type Area = { name: string; paths: string[]; specs: string[] }
type ImpactMap = {
  tier0: string[]
  tier2: string[]
  tier2Keywords: string
  tier2KeywordPaths: string[]
  selfSpecs: string[]
  areas: Area[]
  smoke: { spec: string; grep: string }[]
  desktopOnly?: string[]
  nightOnly?: { spec: string; runWhen: string[] }[]
}

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const map: ImpactMap = JSON.parse(readFileSync('e2e/impact-map.json', 'utf8'))
const repoFiles: string[] = listRepoFiles()
const pick = (files: string[], labels: Label[] = [], m: ImpactMap = map) => classify(files, m, { labels, repoFiles })
const organiserSpecs = map.areas.find((a) => a.name === 'organiser dashboard')!.specs.flatMap((g) => expandGlob(g, repoFiles))
const smokeSpecs = [...new Set(map.smoke.map((s) => s.spec))].sort()

test('globs: ** spans dirs, * stays in one, route-group parentheses are literal', () => {
  assert.ok(matchGlob('docs/a/b.md', 'docs/**'))
  assert.ok(matchGlob('README.md', '**/*.md'))
  assert.ok(!matchGlob('src/lib/a/b.ts', 'src/lib/*.ts'))
  assert.ok(matchGlob('src/app/(public)/events/page.tsx', 'src/app/(public)/events/**'))
  assert.ok(!matchGlob('src/app/public/events/page.tsx', 'src/app/(public)/events/**'))
  assert.ok(matchGlob('next.config.ts', 'next.config.*'))
})

test('docs-only -> tier 0, nothing to run', () => {
  const r = pick(['docs/design.md', 'HANDOFF.md', 'docs/cc-dispatches/x.md'])
  assert.equal(r.tier, 0)
  assert.deepEqual(r.specs, [])
  assert.equal(r.reason.length, 3)
})

test('unit test only (even one about bookings) -> tier 0', () => {
  assert.equal(pick(['scripts/booking-tiers.test.ts']).tier, 0)
})

test('one organiser-dashboard page -> tier 1 with the organiser specs + smoke', () => {
  const r = pick(['src/app/dashboard/organiser/sales/page.tsx'])
  assert.equal(r.tier, 1)
  assert.ok(organiserSpecs.length > 0)
  assert.deepEqual(r.specs, [...new Set(organiserSpecs)].sort())
  assert.deepEqual(r.smokeSpecs, smokeSpecs)
  assert.equal(r.smokeGrep.split('|').length, map.smoke.length)
  assert.match(r.reason[0], /tier1 \(area organiser dashboard\)/)
})

test('a locale string file owned by one area -> tier 1 for that area', () => {
  // Today every dictionary is per language and shared by all areas
  // (src/lib/i18n/dictionaries/*.ts: smoke only, next test). An area-owned
  // string file, like the organiser's eventFormText.ts, is tier 1.
  const r = pick(['src/components/dashboard/eventFormText.ts'])
  assert.equal(r.tier, 1)
  assert.deepEqual(r.specs, [...new Set(organiserSpecs)].sort())
  // and a per-area locale file in a map that has one:
  const m: ImpactMap = { ...map, areas: [...map.areas, { name: 'venue i18n', paths: ['src/i18n/venue/*.json'], specs: ['e2e/dashboard-i18n-venue.spec.ts'] }] }
  const v = pick(['src/i18n/venue/hi.json'], [], m)
  assert.equal(v.tier, 1)
  assert.deepEqual(v.specs, ['e2e/dashboard-i18n-venue.spec.ts'])
})

test('a dictionary (copy only) -> tier 1, smoke only; i18n code stays tier 2', () => {
  const r = pick(['src/lib/i18n/dictionaries/hi.ts', 'src/lib/i18n/dictionaries/en.ts'])
  assert.equal(r.tier, 1)
  assert.deepEqual(r.specs, [])
  assert.deepEqual(r.smokeSpecs, smokeSpecs)
  assert.match(r.reason[0], /tier1 \(area i18n dictionaries/)
  for (const f of ['src/lib/i18n/translate.tsx', 'src/lib/i18n/plural.ts', 'src/lib/i18n/locales.ts']) assert.equal(pick([f]).tier, 2, f)
})

test('a dictionary + an organiser page -> tier 1 with the organiser specs + smoke', () => {
  const r = pick(['src/lib/i18n/dictionaries/en.ts', 'src/app/dashboard/organiser/sales/page.tsx'])
  assert.equal(r.tier, 1)
  assert.deepEqual(r.specs, [...new Set(organiserSpecs)].sort())
})

test('prisma/schema.prisma -> tier 2', () => {
  const r = pick(['prisma/schema.prisma'])
  assert.equal(r.tier, 2)
  assert.match(r.reason[0], /tier2 \(prisma\/\*\*\)/)
})

test('src/lib/x.ts -> tier 2', () => {
  assert.equal(pick(['src/lib/x.ts']).tier, 2)
})

test('unknown path -> tier 2 (fail safe)', () => {
  const r = pick(['foo/bar.txt'])
  assert.equal(r.tier, 2)
  assert.match(r.reason[0], /matched by no rule/)
})

test('tier 1 + tier 2 mix -> tier 2, no spec list', () => {
  const r = pick(['src/app/dashboard/organiser/sales/page.tsx', 'src/app/api/events/route.ts'])
  assert.equal(r.tier, 2)
  assert.deepEqual(r.specs, [])
})

test('workflow file -> tier 2', () => {
  assert.equal(pick(['.github/workflows/e2e-preview.yml']).tier, 2)
})

test('risky keywords -> tier 2 even inside an area', () => {
  assert.equal(pick(['src/app/dashboard/venue/bookings/page.tsx']).tier, 2)
  assert.equal(pick(['src/app/(auth)/login/page.tsx']).tier, 2)
  assert.equal(pick(['src/app/dashboard/admin/settings/LaunchWavesCard.tsx']).tier, 2)
})

test('keywords apply only to src/ and prisma/: specs, docs and scripts are not risky by name', () => {
  // #797 was a false tier 2: a changed spec with "payment" in its name.
  const r = pick(['e2e/admin-paid-bookings.spec.ts'])
  assert.equal(r.tier, 1)
  assert.deepEqual(r.specs, ['e2e/admin-paid-bookings.spec.ts'])
  assert.deepEqual(r.smokeSpecs, smokeSpecs)
  assert.equal(pick(['docs/payment-flow.md', 'e2e/seat-map.spec.ts']).tier, 1)
  assert.equal(pick(['docs/booking-notes.md']).tier, 0)
  // a script with a keyword name is not matched by any area: still tier 2, but by fail safe, not keyword
  const s = pick(['scripts/booking-report.ts'])
  assert.equal(s.tier, 2)
  assert.match(s.reason[0], /matched by no rule/)
  // and src/ still trips the keyword
  assert.match(pick(['src/app/dashboard/venue/bookings/page.tsx']).reason[0], /keyword "booking"/)
})

test('a PR changing only specs -> tier 1 (those specs + smoke)', () => {
  const r = pick(['e2e/footer-legal.spec.ts', 'e2e/ticket-qr.spec.ts'])
  assert.equal(r.tier, 1)
  assert.deepEqual(r.specs, ['e2e/footer-legal.spec.ts', 'e2e/ticket-qr.spec.ts'])
})

test('real PRs (7 Dec re-check): #797 and #796 file lists -> tier 1', () => {
  // #797 fix/paid-off-safety: was tier 2 only for the keyword "booking" in a spec name
  const a = pick(['e2e/admin-paid-bookings.spec.ts', 'scripts/paid-bookings-warning.test.ts', 'src/app/dashboard/admin/settings/page.tsx'])
  assert.equal(a.tier, 1)
  assert.ok(a.specs.includes('e2e/admin-paid-bookings.spec.ts'))
  // #796 fix/partner-screens-clarity: was tier 2 only for the 12 dictionaries under src/lib/**
  const dicts = ['bn', 'de', 'en', 'es', 'fr', 'gu', 'hi', 'kn', 'ml', 'mr', 'ta', 'te'].map((l) => `src/lib/i18n/dictionaries/${l}.ts`)
  const b = pick([...dicts, 'scripts/plus-ones-field.test.ts', 'src/app/dashboard/artist/events/page.tsx',
    'src/app/dashboard/organiser/events/create/page.tsx', 'src/app/dashboard/venue/[id]/page.tsx'])
  assert.equal(b.tier, 1)
  assert.ok(b.specs.includes('e2e/artist-nav.spec.ts'))
  assert.ok(organiserSpecs.every((f) => b.specs.includes(f)))
})

test('a shared component -> tier 2; an admin-only component -> tier 1', () => {
  assert.equal(pick(['src/components/EventCard.tsx']).tier, 2)
  assert.equal(pick(['src/components/admin/FeedbackTrends.tsx']).tier, 1)
})

test('a changed spec (or its snapshot) runs itself', () => {
  const r = pick(['e2e/footer-legal.spec.ts-snapshots/x.png', 'e2e/legal-pages.spec.ts'])
  assert.equal(r.tier, 1)
  assert.ok(r.specs.includes('e2e/footer-legal.spec.ts'))
  assert.ok(r.specs.includes('e2e/legal-pages.spec.ts'))
})

test('label e2e:full -> tier 2', () => {
  assert.equal(pick(['docs/a.md'], [{ name: 'e2e:full', actor: 'someone' }]).tier, 2)
})

test('label e2e:skip by Hitesh -> tier 0', () => {
  assert.equal(pick(['prisma/schema.prisma'], [{ name: 'e2e:skip', actor: HITESH }]).tier, 0)
})

test('label e2e:skip by someone else -> ignored, and the reason says so', () => {
  const r = pick(['prisma/schema.prisma'], [{ name: 'e2e:skip', actor: 'claude[bot]' }])
  assert.equal(r.tier, 2)
  assert.ok(r.reason.some((l: string) => /e2e:skip ignored: added by claude\[bot\]/.test(l)))
})

test('label e2e:approved is reported for the tier-2 gate', () => {
  assert.equal(pick(['prisma/schema.prisma'], [{ name: 'e2e:approved', actor: HITESH }]).approved, true)
  assert.equal(pick(['prisma/schema.prisma']).approved, false)
})

// Label e2e:preview-only (Hitesh, 12 Dec 2026): change hidden behind a preview flag -> tier 2 becomes tier 1.
const previewOnly = (actor: string = HITESH): Label => ({ name: 'e2e:preview-only', actor })
const brandSpecs = ['e2e/brand-logo.spec.ts', 'e2e/new-logo-preview.spec.ts', 'e2e/newlogo-icons.spec.ts']

test('label e2e:preview-only by Hitesh: tier 2 -> tier 1 (touched areas + smoke), reason says so', () => {
  const r = pick(['src/lib/x.ts'], [previewOnly()])
  assert.equal(r.tier, 1)
  assert.deepEqual(r.smokeSpecs, smokeSpecs)
  assert.ok(r.reason.includes(`label e2e:preview-only by ${HITESH}: tier2 -> tier1 (change is behind a preview flag)`))
  // a tier-2 mix keeps the tier-1 area specs it touched
  const m = pick(['src/app/dashboard/organiser/sales/page.tsx', 'src/app/api/events/route.ts'], [previewOnly()])
  assert.equal(m.tier, 1)
  assert.ok(organiserSpecs.every((f) => m.specs.includes(f)))
})

test('label e2e:preview-only by someone else -> ignored, and the reason says so', () => {
  const r = pick(['src/lib/x.ts'], [previewOnly('claude[bot]')])
  assert.equal(r.tier, 2)
  assert.ok(r.reason.some((l: string) => /e2e:preview-only ignored: added by claude\[bot\]/.test(l)))
})

test('label e2e:full beats e2e:preview-only -> tier 2', () => {
  assert.equal(pick(['src/lib/x.ts'], [previewOnly(), { name: 'e2e:full', actor: HITESH }]).tier, 2)
  assert.equal(pick(['docs/a.md'], [{ name: 'e2e:full', actor: HITESH }, previewOnly()]).tier, 2)
})

test('label e2e:preview-only never lowers tier 1 or tier 0', () => {
  const one = pick(['src/app/dashboard/organiser/sales/page.tsx'], [previewOnly()])
  assert.equal(one.tier, 1)
  assert.deepEqual(one.specs, [...new Set(organiserSpecs)].sort())
  assert.equal(pick(['docs/a.md'], [previewOnly()]).tier, 0)
})

test('label e2e:preview-only + brand / new-logo / header files -> brand specs added', () => {
  for (const f of ['src/components/brand/NewLogoMark.tsx', 'src/lib/new-logo-preview.ts', 'src/components/HomeHeader.tsx',
    'src/components/SiteNav.tsx', 'src/components/mobile/MobileTopBar.tsx']) {
    const r = pick([f], [previewOnly()])
    assert.equal(r.tier, 1, f)
    assert.ok(brandSpecs.every((s) => r.specs.includes(s)), f)
  }
  // no brand file -> no brand specs forced in
  assert.ok(!pick(['src/lib/x.ts'], [previewOnly()]).specs.includes('e2e/new-logo-preview.spec.ts'))
})

// Short test (batch 1, 24 Dec 2026): specs_both / specs_phone / night-only.
const nightSpecs = ['e2e/dashboard-i18n-organiser.spec.ts', 'e2e/dashboard-i18n-venue.spec.ts', 'e2e/dashboard-i18n-artist.spec.ts',
  'e2e/new-logo-preview.spec.ts', 'e2e/newlogo-icons.spec.ts']
const isNight = (s: string) => nightSpecs.includes(s)
const checkSplit = (r: ReturnType<typeof pick>) => {
  const both = new Set(r.specsBoth)
  assert.ok(!r.specsPhone.some((s: string) => both.has(s)), 'specs_both and specs_phone overlap')
  assert.deepEqual([...r.specsBoth, ...r.specsPhone].sort(), r.specs.filter((s: string) => !r.nightOnly.includes(s)).sort())
  assert.ok(r.nightOnly.every((s: string) => r.specs.includes(s)))
}
const organiserPage = 'src/app/dashboard/organiser/sales/page.tsx'

test('short test: a changed spec goes to specs_both, the other area specs to specs_phone', () => {
  const r = pick([organiserPage, 'e2e/organiser-events.spec.ts'])
  assert.equal(r.tier, 1)
  assert.ok(r.specsBoth.includes('e2e/organiser-events.spec.ts'))
  assert.ok(!r.specsPhone.includes('e2e/organiser-events.spec.ts'))
  assert.ok(r.specsPhone.includes('e2e/needs-action.spec.ts'))
  checkSplit(r)
})

test('short test: a desktop-only area spec goes to specs_both even when unchanged', () => {
  const r = pick([organiserPage])
  assert.ok(r.specs.includes('e2e/waitlist-wallet-credit.spec.ts'))
  assert.ok(r.specsBoth.includes('e2e/waitlist-wallet-credit.spec.ts'))
  assert.ok(!r.specsPhone.includes('e2e/waitlist-wallet-credit.spec.ts'))
  // every unchanged spec in specs_both is desktop-only
  for (const s of r.specsBoth) assert.ok((map.desktopOnly ?? []).some((g) => matchGlob(s, g)), s)
  checkSplit(r)
})

test('short test: the lists never overlap and their union is specs minus night-only (several diffs)', () => {
  const diffs = [[organiserPage], [organiserPage, 'e2e/dashboard-i18n-organiser.spec.ts'], ['src/app/dashboard/venue/[id]/page.tsx'],
    ['src/app/dashboard/artist/events/page.tsx', 'src/lib/i18n/dictionaries/hi.ts'], ['e2e/footer-legal.spec.ts', 'e2e/ticket-qr.spec.ts'],
    ['src/components/SiteNav.tsx'], ['src/app/tickets/page.tsx', 'src/app/(public)/events/page.tsx']]
  for (const d of diffs) checkSplit(pick(d, d[0] === 'src/components/SiteNav.tsx' ? [previewOnly()] : []))
})

test('night-only: dashboard i18n spec left out of an organiser page change, the reason says so', () => {
  const r = pick([organiserPage])
  assert.ok(r.specs.includes('e2e/dashboard-i18n-organiser.spec.ts'))
  assert.deepEqual(r.nightOnly, ['e2e/dashboard-i18n-organiser.spec.ts'])
  assert.ok(r.reason.some((l: string) => /left to the night .*e2e\/dashboard-i18n-organiser\.spec\.ts/.test(l)))
})

test('night-only: the spec itself changed -> it runs, at both sizes', () => {
  const r = pick([organiserPage, 'e2e/dashboard-i18n-organiser.spec.ts'])
  assert.deepEqual(r.nightOnly, [])
  assert.ok(r.specsBoth.includes('e2e/dashboard-i18n-organiser.spec.ts'))
  // a snapshot of it counts as a change of the spec
  assert.ok(pick(['e2e/dashboard-i18n-venue.spec.ts-snapshots/x.png']).specsBoth.includes('e2e/dashboard-i18n-venue.spec.ts'))
})

test('night-only: a dictionary change runs the dashboard i18n specs of the areas it touches', () => {
  const r = pick(['src/app/dashboard/artist/events/page.tsx', 'src/lib/i18n/dictionaries/hi.ts'])
  assert.deepEqual(r.nightOnly, [])
  assert.ok(r.specsPhone.includes('e2e/dashboard-i18n-artist.spec.ts'))
  // without the dictionary it is left to the night
  assert.deepEqual(pick(['src/app/dashboard/artist/events/page.tsx']).nightOnly, ['e2e/dashboard-i18n-artist.spec.ts'])
})

test("night-only: the organiser's dashboard text (eventFormText.ts) runs the organiser i18n spec", () => {
  const r = pick(['src/components/dashboard/eventFormText.ts'])
  assert.ok(r.specsPhone.includes('e2e/dashboard-i18n-organiser.spec.ts'))
  assert.deepEqual(r.nightOnly, [])
})

test('night-only: brand specs run when a brand file changed, left out otherwise', () => {
  const r = pick(['src/components/SiteNav.tsx'], [previewOnly()])
  assert.ok(r.specsPhone.includes('e2e/new-logo-preview.spec.ts'))
  assert.ok(r.specsPhone.includes('e2e/newlogo-icons.spec.ts'))
  // a brand spec reached through an area with no brand change goes to the night
  const m: ImpactMap = { ...map, areas: [...map.areas, { name: 'x', paths: ['src/app/dev/**'], specs: ['e2e/newlogo-icons.spec.ts'] }] }
  const d = pick(['src/app/dev/page.tsx'], [], m)
  assert.deepEqual(d.nightOnly, ['e2e/newlogo-icons.spec.ts'])
  assert.deepEqual(d.specsPhone, [])
  // the changed brand spec itself always runs
  assert.ok(pick(['e2e/newlogo-icons.spec.ts']).specsBoth.includes('e2e/newlogo-icons.spec.ts'))
})

test('short test lists are empty outside tier 1: tier 2 and a release to main are unchanged', () => {
  // A qa->main release is forced to tier 2 by e2e-preview.yml (base main) before this script; tier 2 = full.
  for (const r of [pick(['prisma/schema.prisma']), pick(['src/lib/x.ts', organiserPage]), pick([organiserPage], [{ name: 'e2e:full', actor: HITESH }])]) {
    assert.equal(r.tier, 2)
    assert.deepEqual(r.specs, [])
    assert.deepEqual(r.specsBoth, [])
    assert.deepEqual(r.specsPhone, [])
    assert.deepEqual(r.nightOnly, [])
    assert.ok(!r.reason.some((l: string) => /left to the night/.test(l)))
  }
  const z = pick(['docs/a.md'])
  assert.equal(z.tier, 0)
  assert.deepEqual([z.specsBoth, z.specsPhone], [[], []])
})

test('map integrity: every dashboard-i18n-*.spec.ts is night-only, and every night-only spec exists', () => {
  for (const f of repoFiles.filter((f) => /^e2e\/dashboard-i18n-[^/]*\.spec\.ts$/.test(f))) assert.ok(isNight(f), f)
  assert.deepEqual((map.nightOnly ?? []).map((n) => n.spec).sort(), [...nightSpecs].sort())
  for (const s of nightSpecs) assert.ok(repoFiles.includes(s), s)
})

test('one desktop-only list: playwright.config.ts reads map.desktopOnly and lists no spec of its own', () => {
  const cfg = readFileSync('playwright.config.ts', 'utf8')
  assert.match(cfg, /const desktopOnly: string\[\] = impactMap\.desktopOnly;/)
  for (const g of map.desktopOnly ?? []) assert.ok(!cfg.includes(`"${g}"`), `playwright.config.ts lists ${g}: keep the list in e2e/impact-map.json`)
  assert.ok((map.desktopOnly ?? []).length > 0)
  for (const g of map.desktopOnly ?? []) assert.ok(expandGlob(g, repoFiles).length > 0, `desktopOnly ${g} matches no spec`)
})

test('map integrity: every area spec glob matches at least one existing spec file', () => {
  for (const a of map.areas) for (const g of a.specs) {
    assert.ok(expandGlob(g, repoFiles).some((f: string) => f.endsWith('.spec.ts')), `${a.name}: ${g} matches no spec`)
  }
})

test('map integrity: every smoke test exists in its spec file', () => {
  for (const s of map.smoke) {
    const src = readFileSync(s.spec, 'utf8')
    assert.ok(src.includes(s.grep), `${s.spec}: no test titled "${s.grep}"`)
  }
})

test('map integrity: every area path glob matches a real file', () => {
  const srcFiles: string[] = listRepoFiles(undefined, 'src')
  for (const a of map.areas) for (const g of a.paths) {
    assert.ok(expandGlob(g, srcFiles).length > 0, `${a.name}: ${g} matches no file`)
  }
})

console.log(`\n${passed} passed`)
