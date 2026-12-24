// One 7-day refund rule (owner, 24 Dec 2026) - self-tests for
// src/lib/refund-rule.ts, plus a grep that no other refund day number is
// left in src. Regression shape: on origin/qa refund-rule.ts does not exist
// and refund-policy.ts says 14 / 7 with a 50% tier, so this fails; on the
// branch it passes. The day maths is run again in child processes with the
// machine zone set to UTC and America/New_York.
//
//   npx tsx scripts/refund-rule.test.ts
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  REFUND_FULL_MIN_DAYS,
  istDaysBefore,
  lastFullRefundDay,
  refundDueByDay,
  refundOutcome,
} from '../src/lib/refund-rule'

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

const zone = process.env.TZ || '(machine default)'
// The show on 20 Jan 2027, stored as UTC midnight of the chosen day.
const show = new Date('2027-01-20T00:00:00Z')
const at = (ist: string) => new Date(`${ist}+05:30`)

test(`[${zone}] the threshold is 7 days`, () => assert.equal(REFUND_FULL_MIN_DAYS, 7))

test(`[${zone}] 8, 7, 6 India days before`, () => {
  assert.equal(istDaysBefore(show, at('2027-01-12T12:00:00')), 8)
  assert.equal(istDaysBefore(show, at('2027-01-13T12:00:00')), 7)
  assert.equal(istDaysBefore(show, at('2027-01-14T12:00:00')), 6)
  assert.equal(refundOutcome({ cancelledBySide: 'PAYER', showDate: show, now: at('2027-01-12T12:00:00') }), 'FULL')
  assert.equal(refundOutcome({ cancelledBySide: 'PAYER', showDate: show, now: at('2027-01-13T12:00:00') }), 'FULL')
  assert.equal(refundOutcome({ cancelledBySide: 'PAYER', showDate: show, now: at('2027-01-14T12:00:00') }), 'NONE')
})

test(`[${zone}] 23:59 and 00:01 India time on the edge`, () => {
  // 23:59 on day -7 is still 7 days: full. 00:01 the next day is 6: none.
  assert.equal(refundOutcome({ cancelledBySide: 'PAYER', showDate: show, now: at('2027-01-13T23:59:00') }), 'FULL')
  assert.equal(refundOutcome({ cancelledBySide: 'PAYER', showDate: show, now: at('2027-01-14T00:01:00') }), 'NONE')
  // 00:01 on day -7 is 7 days: full (the clock time never matters).
  assert.equal(refundOutcome({ cancelledBySide: 'PAYER', showDate: show, now: at('2027-01-13T00:01:00') }), 'FULL')
})

test(`[${zone}] the receiver cancelling is always full`, () => {
  for (const d of ['2027-01-12T12:00:00', '2027-01-14T12:00:00', '2027-01-19T23:59:00', '2027-01-20T10:00:00']) {
    assert.equal(refundOutcome({ cancelledBySide: 'RECEIVER', showDate: show, now: at(d) }), 'FULL')
  }
})

test(`[${zone}] a show stored with a time of day uses its India day`, () => {
  // 13:00Z = 18:30 India, same day.
  assert.equal(istDaysBefore(new Date('2027-01-20T13:00:00Z'), at('2027-01-13T09:00:00')), 7)
  // 20:00Z = 01:30 India the NEXT day.
  assert.equal(istDaysBefore(new Date('2027-01-19T20:00:00Z'), at('2027-01-13T09:00:00')), 7)
})

test(`[${zone}] last full-refund day and pay-back day`, () => {
  assert.equal(lastFullRefundDay(show), '2027-01-13')
  assert.equal(lastFullRefundDay(new Date('2027-03-03T00:00:00Z')), '2027-02-24')
  assert.equal(refundDueByDay(at('2026-12-27T23:30:00')), '2027-01-03')
  assert.equal(refundDueByDay(new Date('2026-12-27T20:00:00Z')), '2027-01-04') // 01:30 India on the 28th
})

if (!process.env.REFUND_RULE_CHILD) {
  test('same answers with the machine zone UTC and America/New_York', () => {
    for (const tz of ['UTC', 'America/New_York']) {
      const out = execFileSync(process.execPath, [...process.execArgv, __filename], {
        env: { ...process.env, TZ: tz, REFUND_RULE_CHILD: '1' },
        encoding: 'utf8',
      })
      assert.match(out, new RegExp(`ok - \\[${tz.replace('/', '\\/')}\\] 23:59 and 00:01`))
      assert.doesNotMatch(out, /not ok/)
    }
  })

  test('no other refund day number is left in src', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|tsx)$/.test(name) && !p.endsWith(join('lib', 'refund-rule.ts'))) {
          const text = readFileSync(p, 'utf8')
          // A *_DAYS constant about refunds set to a literal number.
          for (const m of text.matchAll(/export const (\w*REFUND\w*DAYS\w*)\s*=\s*(\d+)/g)) offenders.push(`${p}: ${m[1]} = ${m[2]}`)
          if (/REFUND_HALF_MIN_DAYS|'50pct'|'14plus'/.test(text)) offenders.push(`${p}: old 14/7 tier`)
        }
      }
    }
    walk(join(__dirname, '..', 'src'))
    assert.deepEqual(offenders, [])
  })
}

if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('all passed')
