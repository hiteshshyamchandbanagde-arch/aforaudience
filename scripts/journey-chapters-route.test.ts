// GEN-2612-002 (13 Dec) - route-level self-test for My Journey chapters in
// PATCH /api/artists/me. Route handlers need a session + DB, so (like
// launch-waves-routes.test.ts) this reads the source and checks the wiring;
// journey-chapters.test.ts proves planJourneyPatch's behaviour (400
// JOURNEY_DISABLED when OFF, over-limit rejection, publish needs the
// checkbox + publishable chapters). Regression shape: on origin/qa the route
// has no journey handling, so this fails; on the branch it passes.
//
//   npx tsx scripts/journey-chapters-route.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ROOT = join(__dirname, '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')
const route = read('src/app/api/artists/me/route.ts')

function handlerSource(src: string, method: string): string {
  const start = src.indexOf(`export async function ${method}(`)
  assert.ok(start >= 0, `no ${method} handler`)
  const next = src.indexOf('\nexport ', start + 1)
  return next < 0 ? src.slice(start) : src.slice(start, next)
}

const patch = handlerSource(route, 'PATCH')

test('PATCH plans the journey update with the admin switch value', () => {
  assert.match(patch, /planJourneyPatch\(body,\s*\{\s*enabled:\s*await getJourneyChaptersEnabled\(\)/)
})

test('PATCH plans before the artist update and returns the plan error status', () => {
  const plan = patch.indexOf('planJourneyPatch(')
  const write = patch.indexOf('prisma.artist.update(')
  assert.ok(plan > 0 && write > 0 && plan < write, 'planJourneyPatch must run before prisma.artist.update')
  assert.match(patch, /if \(!journeyPlan\.ok\)[\s\S]{0,200}status:\s*journeyPlan\.status/)
  assert.match(patch, /\.\.\.journeyPlan\.data/)
})

test('GET tells the edit page whether the switch is on', () => {
  assert.match(handlerSource(route, 'GET'), /journeyChaptersEnabled/)
})

test('admin platform-settings API accepts journeyChaptersEnabled as a boolean only', () => {
  const admin = read('src/app/api/admin/platform-settings/route.ts')
  assert.match(admin, /typeof body\.journeyChaptersEnabled !== 'boolean'/)
  assert.match(admin, /setJourneyChaptersEnabled\(body\.journeyChaptersEnabled\)/)
})

test('switch defaults OFF in the schema', () => {
  assert.match(read('prisma/schema.prisma'), /journeyChaptersEnabled\s+Boolean\s+@default\(false\)/)
})

test('public profile: only a visible journey is passed, raw journey* columns are stripped', () => {
  const page = read('src/app/(public)/artists/[id]/page.tsx')
  assert.match(page, /showPublicJourney\(\{\s*enabled: journeyEnabled/)
  for (const col of ['journeyChapters', 'journeyVisibility', 'journeyPublishedAt', 'journeyTermsVersion']) {
    assert.match(page, new RegExp(`${col}: _\\w+`), `${col} must be stripped before the client`)
  }
  assert.match(page, /publicJourney=\{publicJourney\}/)
})

console.log(`\n${passed} passed, 0 failed`)
