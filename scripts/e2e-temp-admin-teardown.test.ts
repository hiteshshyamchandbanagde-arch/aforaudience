// FIX-2 item 8 (night 21 Dec) - the Tier-1 smoke step failed with "Error
// reading storage state e2e/.auth/temp-admin.json". The step before it hit
// its 15-min limit; that interrupted run's global teardown was still going
// when the smoke step's setup wrote its own temp admin, and it deleted the
// fixed e2e/.auth files regardless of whose they were. Regression shape: on
// origin/qa removeRunFiles / ownTempAdminRun do not exist (teardown read
// RUN_FILE and rmSync'd both files unconditionally), so this fails; on the
// branch a teardown only removes the files while they are still its run's.
//
//   npx tsx scripts/e2e-temp-admin-teardown.test.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { TEMP_ADMIN_RUN_ENV, ownTempAdminRun, removeRunFiles, type TempAdminRun } from '../e2e/helpers/temp-admin'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const run = (id: string): TempAdminRun => ({
  id,
  email: `e2e.admin.${id}@example.com`,
  tokenKey: '--afa-selected',
  originalValue: 'var(--afa-amber)',
  originalUpdatedBy: null,
})

function setup(owner: TempAdminRun) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afa-temp-admin-'))
  const files = { runFile: path.join(dir, 'temp-admin-run.json'), authFile: path.join(dir, 'temp-admin.json') }
  fs.writeFileSync(files.runFile, JSON.stringify(owner))
  fs.writeFileSync(files.authFile, '{"cookies":[],"origins":[]}')
  return files
}

test("an earlier run's teardown leaves the next run's files alone", () => {
  const older = run('e2eadminolder')
  const files = setup(run('e2eadminnewer'))
  assert.equal(removeRunFiles(older, files), false)
  assert.equal(fs.existsSync(files.authFile), true, 'temp-admin.json of the newer run is still there')
  assert.equal(fs.existsSync(files.runFile), true)
})

test("a run's teardown removes its own files", () => {
  const own = run('e2eadminown')
  const files = setup(own)
  assert.equal(removeRunFiles(own, files), true)
  assert.equal(fs.existsSync(files.authFile), false)
  assert.equal(fs.existsSync(files.runFile), false)
})

test('nothing to remove when there is no run file', () => {
  const files = setup(run('e2eadminx'))
  fs.rmSync(files.runFile)
  assert.equal(removeRunFiles(run('e2eadminx'), files), false)
})

test("teardown uses its own process's run, not the run file's", () => {
  const own = run('e2eadminmine')
  process.env[TEMP_ADMIN_RUN_ENV] = JSON.stringify(own)
  try {
    assert.deepEqual(ownTempAdminRun(), own)
  } finally {
    delete process.env[TEMP_ADMIN_RUN_ENV]
  }
})

console.log(`\n${passed} passed`)
