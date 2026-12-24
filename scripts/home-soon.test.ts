// B9-6 (23 Dec 2026) - self-tests for src/lib/home-soon.ts. Fails on
// origin/qa (module missing; home said "This week" over a 30 Jan show).
//   npx tsx scripts/home-soon.test.ts
import assert from 'node:assert/strict'
import { soonEyebrowKind } from '../src/lib/home-soon'

const now = new Date('2026-12-23T12:00:00Z')
assert.equal(soonEyebrowKind(['2026-12-24T14:00:00Z', '2026-12-30T12:00:00Z'], now), 'thisWeek')
assert.equal(soonEyebrowKind(['2026-12-24T14:00:00Z', '2027-01-30T14:00:00Z'], now), 'comingUp')
assert.equal(soonEyebrowKind(['2026-12-30T12:00:01Z'], now), 'comingUp')
assert.equal(soonEyebrowKind([], now), 'comingUp')
console.log('ok - home-soon: 4 checks passed')
