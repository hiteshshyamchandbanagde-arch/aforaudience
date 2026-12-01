// S1b-a (Hitesh, 9 Nov) - route-level self-tests for the launch wave gates.
// Route handlers need a session + DB, so (like otp-signup-verify.test.ts)
// this reads each gated route's source and checks:
//   1. it calls the gate for the right wave,
//   2. the gate runs before the first DB write in that handler,
//   3. the gate's refusal is returned as the 403 WAVE_CLOSED body.
// Combined with launch-waves.test.ts (which proves waveBlock returns the
// 403 WAVE_CLOSED body when the injected flag is off, null when on, and
// that ADMIN bypasses) this covers "each gated route refuses when its flag
// is off and is unchanged when on" without ever writing the QA
// PlatformSettings row. Regression shape: on origin/qa no route calls the
// gate, so this fails; on the branch it passes.
//
//   npx tsx scripts/launch-waves-routes.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ROOT = join(__dirname, '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

const WRITE_RE = /prisma\.\w+\.(create|createMany|upsert|update|updateMany)\(|\$transaction\(/

/** Source of the exported handler `method`, up to the next top-level export. */
function handlerSource(src: string, method: string): string {
  const start = src.indexOf(`export async function ${method}(`)
  assert.ok(start >= 0, `no ${method} handler`)
  const next = src.indexOf('\nexport ', start + 1)
  return next < 0 ? src.slice(start) : src.slice(start, next)
}

type Gate = { file: string; method: string; wave: 'W1' | 'W2' | 'W3' | 'W4'; call?: RegExp; cond?: RegExp }

export const GATES: Gate[] = [
  { file: 'src/app/api/auth/register/route.ts', method: 'POST', wave: 'W1' },
  { file: 'src/app/api/organisers/apply/route.ts', method: 'POST', wave: 'W2' },
  { file: 'src/app/api/venue-owners/apply/route.ts', method: 'POST', wave: 'W2' },
  { file: 'src/app/api/artists/apply/route.ts', method: 'POST', wave: 'W2' },
  { file: 'src/app/api/bookings/route.ts', method: 'POST', wave: 'W3' },
  // Paid direct bookings (W2 since 30 Nov 2026; W4 retired) - venue booking
  // (request) creation when amount > 0, PAID / BUY_IN performance creation.
  { file: 'src/app/api/venue-bookings/route.ts', method: 'POST', wave: 'W2', call: /launchWaveBlock\(DIRECT_BOOKINGS_WAVE/, cond: /isPaidVenueBooking\(amount\)/ },
  { file: 'src/app/api/events/route.ts', method: 'POST', wave: 'W2', call: /launchWaveBlock\(DIRECT_BOOKINGS_WAVE/, cond: /venueId && isPaidVenueBooking\(bookingAmount\)/ },
  { file: 'src/app/api/events/[id]/invite-artist/route.ts', method: 'POST', wave: 'W2', call: /launchWaveBlock\(DIRECT_BOOKINGS_WAVE/, cond: /isPaidPerformance\(event\.defaultCompensationType\)/ },
  { file: 'src/app/api/events/[id]/tour-lineup/route.ts', method: 'POST', wave: 'W2', call: /launchWaveBlock\(DIRECT_BOOKINGS_WAVE/, cond: /isPaidPerformance\(event\.defaultCompensationType\)/ },
  { file: 'src/app/api/applications/[id]/route.ts', method: 'PATCH', wave: 'W2', call: /launchWaveBlock\(DIRECT_BOOKINGS_WAVE/, cond: /status === 'APPROVED' && isPaidPerformance\(w4CompType\)/ },
]

for (const g of GATES) {
  test(`${g.wave} gate on ${g.method} ${g.file} runs before any DB write`, () => {
    const body = handlerSource(read(g.file), g.method)
    const call = g.call ?? new RegExp(`launchWaveBlock\\(\\s*"?'?${g.wave}`)
    const gateAt = body.search(call)
    assert.ok(gateAt >= 0, `${g.file} does not call the ${g.wave} gate`)
    // Direct-booking gates apply to paid creates only: the condition guards the gate call.
    if (g.cond) assert.match(body.slice(Math.max(0, gateAt - 120), gateAt), g.cond)
    const writeAt = body.search(WRITE_RE)
    if (writeAt >= 0) assert.ok(gateAt < writeAt, `${g.file}: ${g.wave} gate runs after a DB write`)
    // The refusal is sent as-is (status 403, body with code WAVE_CLOSED).
    assert.match(body.slice(gateAt), /NextResponse\.json\(\s*\w+\.body,\s*\{\s*status:\s*\w+\.status\s*\}\s*\)/)
  })
}

test('no API route gates on W4 any more (retired 30 Nov 2026)', () => {
  const { execSync } = require('node:child_process') as typeof import('node:child_process')
  const hits = execSync("grep -rln \"launchWaveBlock(\\s*['\\\"]W4\" src/app/api || true", { encoding: 'utf8' }).trim()
  assert.equal(hits, '', `W4 gate still used in: ${hits}`)
})

test('W1 gate on Google adapter.createUser runs before prisma.user.create', () => {
  const src = read('src/lib/auth.ts')
  const start = src.indexOf('createUser: async')
  assert.ok(start >= 0)
  const body = src.slice(start, src.indexOf('prisma.user.create', start))
  assert.match(body, /isWaveOpen\(.*?"W1"\)\)\s*throw new WaveClosedError\("W1"\)/)
})

test('only register + Google adapter create users (any new path must be gated)', () => {
  const out = execSync(`grep -rlE "prisma\\.user\\.(create|upsert)\\(" src || true`, { cwd: ROOT }).toString().trim().split('\n').filter(Boolean).sort()
  assert.deepEqual(out, ['src/app/api/auth/register/route.ts', 'src/lib/auth.ts'])
})

test('POST /api/applications only ever auto-creates FREE performances (W2, not W4)', () => {
  const body = handlerSource(read('src/app/api/applications/route.ts'), 'POST')
  const creates = body.match(/performance\.create\(\{[\s\S]*?\}\)/g) ?? []
  assert.ok(creates.length > 0)
  for (const c of creates) assert.match(c, /compensationType: 'FREE'/)
})

test('every performance.create in an API route is gated, FREE-only, or in-flight', () => {
  const out = execSync(`grep -rlE "performance\\.create\\(" src || true`, { cwd: ROOT }).toString().trim().split('\n').filter(Boolean).sort()
  assert.deepEqual(out, [
    'src/app/api/applications/[id]/route.ts', // gated (direct bookings, W2)
    'src/app/api/applications/route.ts', // FREE only
    'src/app/api/events/[id]/invite-artist/route.ts', // gated (direct bookings, W2)
    'src/app/api/events/[id]/tour-lineup/route.ts', // gated (direct bookings, W2)
    'src/lib/performance-direct-pay.server.ts', // waitlist promotion of an in-flight slot
  ])
})

console.log(`\n${passed} passed`)
