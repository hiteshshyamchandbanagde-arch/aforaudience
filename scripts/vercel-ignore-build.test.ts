// Vercel ignored-build-step decision (Hitesh, 7 Dec 2026: cut Build CPU
// minutes). Run with tsx:
//
//   npx tsx scripts/vercel-ignore-build.test.ts
//
// Fails on origin/qa (scripts/vercel-ignore-build.mjs does not exist there)
// and passes once the module and vercel.json ignoreCommand are in place.
// Vercel contract: exit 0 = skip, exit 1 = build.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  changedFilesBetween,
  decide,
  main,
} from './vercel-ignore-build.mjs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ROOT = path.join(__dirname, '..')
const DOCS = ['docs/cc-dispatches/x.md', 'HANDOFF.md']
const silent = (fn: () => number) => {
  const log = console.log
  console.log = () => {}
  try {
    return fn()
  } finally {
    console.log = log
  }
}

test('production always builds, even [wip] docs-only', () => {
  assert.equal(
    decide({ env: 'production', ref: 'feat/x', message: 'x [wip]', changedFiles: DOCS }).decision,
    'build',
  )
})

test('ref main always builds, even [wip] docs-only', () => {
  assert.equal(
    decide({ env: 'preview', ref: 'main', message: 'x [wip]', changedFiles: DOCS }).decision,
    'build',
  )
})

test('[wip] on a feature branch skips (even with code changes)', () => {
  assert.equal(
    decide({ env: 'preview', ref: 'feat/x', message: 'fix: thing [wip]', changedFiles: ['src/a.ts'] }).decision,
    'skip',
  )
})

test('[wip] on qa builds when code changed', () => {
  assert.equal(
    decide({ env: 'preview', ref: 'qa', message: 'fix: thing [wip]', changedFiles: ['src/a.ts'] }).decision,
    'build',
  )
})

test('docs-only skips on qa', () => {
  assert.equal(
    decide({ env: 'preview', ref: 'qa', message: 'docs(dispatch): x', changedFiles: DOCS }).decision,
    'skip',
  )
})

test('docs-only skips on a branch (*.md at any path counts)', () => {
  assert.equal(
    decide({ env: 'preview', ref: 'feat/x', message: 'docs', changedFiles: [...DOCS, 'src/app/README.md'] }).decision,
    'skip',
  )
})

test('docs + one src/ file builds', () => {
  assert.equal(
    decide({ env: 'preview', ref: 'qa', message: 'x', changedFiles: [...DOCS, 'src/app/page.tsx'] }).decision,
    'build',
  )
})

test('e2e/ only builds (e2e-preview needs the deployment)', () => {
  assert.equal(
    decide({ env: 'preview', ref: 'feat/x', message: 'test: x', changedFiles: ['e2e/a.spec.ts'] }).decision,
    'build',
  )
})

test('unknown or empty changed files build', () => {
  assert.equal(decide({ env: 'preview', ref: 'qa', message: 'x', changedFiles: null }).decision, 'build')
  assert.equal(decide({ env: 'preview', ref: 'qa', message: 'x', changedFiles: [] }).decision, 'build')
})

test('empty previous SHA builds (no git call)', () => {
  let calls = 0
  const run = () => {
    calls++
    return 'docs/a.md\n'
  }
  assert.equal(changedFilesBetween({ prevSha: '', sha: 'abc', run }), null)
  assert.equal(calls, 0)
  const code = silent(() =>
    main({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'qa', VERCEL_GIT_COMMIT_MESSAGE: 'docs', VERCEL_GIT_PREVIOUS_SHA: '', VERCEL_GIT_COMMIT_SHA: 'abc' }, run),
  )
  assert.equal(code, 1)
})

test('diff error builds (after one fetch --depth=50 retry)', () => {
  const seen: string[] = []
  const run = (args: string[]) => {
    seen.push(args[0])
    throw new Error('bad object')
  }
  assert.equal(changedFilesBetween({ prevSha: 'a', sha: 'b', run }), null)
  assert.deepEqual(seen, ['diff', 'fetch'])
  const code = silent(() =>
    main({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'qa', VERCEL_GIT_COMMIT_MESSAGE: 'docs', VERCEL_GIT_PREVIOUS_SHA: 'a', VERCEL_GIT_COMMIT_SHA: 'b' }, run),
  )
  assert.equal(code, 1)
})

test('shallow clone: diff fails once, fetch fixes it, docs-only skips', () => {
  let diffs = 0
  const run = (args: string[]) => {
    if (args[0] === 'fetch') return ''
    if (++diffs === 1) throw new Error('shallow')
    return 'docs/a.md\nAGENTS.md\n'
  }
  const code = silent(() =>
    main({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'qa', VERCEL_GIT_COMMIT_MESSAGE: 'docs', VERCEL_GIT_PREVIOUS_SHA: 'a', VERCEL_GIT_COMMIT_SHA: 'b' }, run),
  )
  assert.equal(code, 0)
})

test('vercel.json wires the ignoreCommand and keeps regions + crons', () => {
  const cfg = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'))
  assert.equal(cfg.ignoreCommand, 'sh scripts/vercel-ignore-build.sh')
  assert.deepEqual(cfg.regions, ['bom1'])
  assert.ok(Array.isArray(cfg.crons) && cfg.crons.length > 0)
})

console.log(`\n${passed} passed`)
