// Batch 3 item 3 (24 Dec 2026) - the 15-minute cron
// (/api/cron/post-show-rating-prompts) keeps every pass to a small batch and
// one failing pass never stops the others. Source checks, no database.
// Fails on origin/qa: the rating-prompt and no-show queries had no `take`, the
// rating pass sat outside its own try/catch (an error there skipped every
// other pass and returned 500), and the direct-pay / UPI passes were unbounded.
//   npx tsx scripts/cron-batch.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const route = read('src/app/api/cron/post-show-rating-prompts/route.ts')

/** Every `findMany({ ... })` call's argument text in a source file. */
function findManyBlocks(src: string): string[] {
  const out: string[] = []
  let i = 0
  while ((i = src.indexOf('.findMany(', i)) !== -1) {
    let depth = 0
    let j = i + '.findMany'.length
    for (; j < src.length; j++) {
      if (src[j] === '(') depth++
      else if (src[j] === ')' && --depth === 0) break
    }
    out.push(src.slice(i, j + 1))
    i = j
  }
  return out
}

test('route: every findMany has a take', () => {
  const blocks = findManyBlocks(route)
  assert.ok(blocks.length >= 2, 'expected the rating and no-show queries')
  for (const b of blocks) assert.match(b, /take: CRON_BATCH/, b.slice(0, 120))
})

const PASSES = [
  'ratingPromptPass(now)',
  'autoNoShowPass(now)',
  'expireDirectPayBookings(',
  'expireDirectPayPerformances(',
  'sendAudienceUpiReminders(now)',
  'retryOwedRefunds(now)',
  'venueLostAutoCancelPass(now)',
  'doorReleasePass(now, CRON_BATCH)',
  'doorReminderPass(now, CRON_BATCH)',
]

test('route: every pass runs inside its own try/catch', () => {
  const get = route.slice(route.indexOf('export async function GET'))
  const lines = get.split('\n')
  for (const pass of PASSES) {
    const idx = lines.findIndex((l) => l.includes(pass))
    assert.ok(idx > 0, `${pass} is called from GET`)
    assert.match(lines[idx - 1], /^\s*try \{\s*$/, `${pass} directly inside a try`)
    const after = lines.slice(idx + 1, idx + 3).join('\n')
    assert.match(after, /\} catch \(err\) \{/, `${pass} has its own catch`)
  }
})

test('route: direct-pay expiry passes get the batch cap', () => {
  assert.match(route, /expireDirectPayBookings\(\{\}, now, CRON_BATCH\)/)
  assert.match(route, /expireDirectPayPerformances\(\{\}, now, CRON_BATCH\)/)
})

test('direct-pay expiry helpers honour the cap', () => {
  for (const p of ['src/lib/venue-direct-pay.server.ts', 'src/lib/performance-direct-pay.server.ts']) {
    const src = read(p)
    const fn = src.slice(src.indexOf('export async function expireDirectPay'))
    assert.match(fn.slice(0, 200), /take\?: number/, p)
    assert.match(findManyBlocks(fn)[0], /take \? \{ take/, p)
  }
})

test('audience UPI reminders, owed refunds and venue-lost passes: every query that loops is capped', () => {
  for (const b of findManyBlocks(read('src/lib/audience-upi.server.ts'))) assert.match(b, /take: /, b.slice(0, 120))
  const refunds = read('src/lib/refund-owed.server.ts')
  const retry = refunds.slice(refunds.indexOf('export async function retryOwedRefunds'))
  for (const b of findManyBlocks(retry)) assert.match(b, /take: RETRY_BATCH/)
  const lost = read('src/lib/venue-lost-auto-cancel.server.ts')
  assert.match(lost, /take: 50/)
  assert.match(lost, /cancels < BATCH/)
})

console.log(`\n${passed} passed`)
