// S2 (22 Dec) - guard: e2e specs must not make the app push to real people's
// phones. On 22 Dec a real tester's phone got "You've been tagged ... E2E Tag
// reach 1440" and "You're in the lineup! ... E2E Fixture" pushes because specs
// tagged / approved QA persona accounts whose push subscriptions belonged to
// real devices.
//
// Regression shape: on origin/qa e2e/companion-tagging-reach.spec.ts tags
// "Hrithik" (a persona), so check B fails; passes on the branch.
//
//   npx tsx scripts/e2e-push-targets.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

let passed = 0
let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    passed++
    console.log(`ok - ${name}`)
  } catch (e) {
    failed++
    console.log(`not ok - ${name}\n${(e as Error).message}`)
  }
}

const ROOT = join(__dirname, '..')
const E2E = join(ROOT, 'e2e')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const n of readdirSync(dir)) {
    if (n === '.auth' || n === 'node_modules' || n.endsWith('-snapshots')) continue
    const p = join(dir, n)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (/\.(ts|js|mjs)$/.test(n)) out.push(p)
  }
  return out
}
const files = walk(E2E).map((p) => ({ rel: relative(ROOT, p).replace(/\\/g, '/'), src: readFileSync(p, 'utf8') }))

/** Real people with real phones on QA (never a spec target). */
const REAL_PEOPLE = [
  'AFA2612002340', 'hit.mausami.joshi@example.com', 'OrganiserDec20', // Mausami
  'AFA2612002499', 'poonambokadebangade@gmail.com', 'poonambokade', 'cmxwt76u3000002ntg5292ue0', // Poonam + her venue
]
/** QA personas whose push subscriptions can be a tester's real phone: never a push RECIPIENT of a spec action. */
const PERSONA_TARGETS = [
  'AFA2609000463', 'atul.audience@aforaudience.qa', 'qa_demo_aud_full', 'Atul', // Atul
  'AFA2609000461', 'omkar.organiser@aforaudience.qa', 'qa_demo_org_full', 'Omkar', // Omkar
  'AFA2609000462', 'hrithik.artist@aforaudience.qa', 'qa_demo_art_full', 'Hrithik', // Hrithik
]

test('A - no e2e file references a real person\'s account', () => {
  const hits = files.flatMap((f) => REAL_PEOPLE.filter((id) => f.src.includes(id)).map((id) => `${f.rel}: ${id}`))
  assert.deepEqual(hits, [], `e2e must not target real QA people:\n${hits.join('\n')}`)
})

test('B - companion tag steps never tag a persona (the tag push goes to their phone)', () => {
  const hits: string[] = []
  for (const f of files) {
    if (!/data-afa-going-tag|data-afa-tag-friends|\/companions|addUserIds/.test(f.src)) continue
    // A search typed into the tag box, or a tagged id/name sent to the API.
    const fills = [...f.src.matchAll(/\.fill\(\s*["'`]([^"'`]+)["'`]\s*\)/g)].map((m) => m[1])
    const adds = [...f.src.matchAll(/addUserIds\s*:\s*\[([^\]]*)\]/g)].map((m) => m[1])
    for (const v of [...fills, ...adds]) {
      for (const p of PERSONA_TARGETS) if (v.toLowerCase().includes(p.toLowerCase())) hits.push(`${f.rel}: tags "${v}"`)
    }
  }
  assert.deepEqual(hits, [], `tag a spec-owned user instead:\n${hits.join('\n')}`)
})

// Specs where an artist persona applies to an event (POST /api/applications):
// approval / auto-approval pushes "You're in the lineup!" to that persona.
// Known today; fixing them needs an e2e-owned artist persona (a QA seed
// change) or the product guard proposed in S2's status. This list may only
// shrink: a new spec cannot join it, and a fixed spec must leave it.
const KNOWN_ARTIST_PERSONA_APPLY = ['e2e/performance-direct-pay.spec.ts', 'e2e/waitlist-wallet-credit.spec.ts']

test('C - no NEW spec makes an artist persona apply (lineup push to a real phone); list only shrinks', () => {
  const now = files
    .filter((f) => /api\/applications/.test(f.src) && /authFile\(\s*["'](hrithik|shahrukh)["']\s*\)|openAs\([^)]*["'](hrithik|shahrukh)["']/.test(f.src))
    .map((f) => f.rel)
    .sort()
  const added = now.filter((r) => !KNOWN_ARTIST_PERSONA_APPLY.includes(r))
  const gone = KNOWN_ARTIST_PERSONA_APPLY.filter((r) => !now.includes(r))
  assert.deepEqual(added, [], `new spec makes an artist persona apply - use an e2e-owned artist:\n${added.join('\n')}`)
  assert.deepEqual(gone, [], `fixed - remove from KNOWN_ARTIST_PERSONA_APPLY:\n${gone.join('\n')}`)
})

test('D - guard self-check: detector catches the 22 Dec shape', () => {
  const src = `await tagStep.getByRole("textbox").fill("Hrithik"); // data-afa-going-tag`
  const v = [...src.matchAll(/\.fill\(\s*["'`]([^"'`]+)["'`]\s*\)/g)].map((m) => m[1])
  assert.ok(v.some((x) => PERSONA_TARGETS.some((p) => x.toLowerCase().includes(p.toLowerCase()))))
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed) process.exit(1)
