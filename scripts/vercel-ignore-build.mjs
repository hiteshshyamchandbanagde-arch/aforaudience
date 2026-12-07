// Vercel "Ignored Build Step" decision (Hitesh, 7 Dec 2026: cut Build CPU
// minutes). Run by scripts/vercel-ignore-build.sh via vercel.json's
// "ignoreCommand". Vercel's contract: exit 0 = SKIP the build, exit 1 = BUILD.
//
// Rules, in order:
//   1. production deploy or ref `main`                 -> build (always)
//   2. commit message contains [wip], ref not qa/main  -> skip (mid-task commit)
//   3. every changed file is under docs/ or is *.md    -> skip (any branch)
//   4. anything else                                   -> build
// Never skip on doubt: no previous SHA, a failed diff or an empty file list
// all build. e2e/** changes build (e2e-preview needs the PR head's preview).
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** True when a changed path cannot affect the deployed site. */
export function isDocsOnlyPath(file) {
  return file.startsWith('docs/') || file.toLowerCase().endsWith('.md')
}

/**
 * Pure decision. changedFiles is string[] or null (null = unknown: no
 * previous SHA, or the diff failed).
 * @returns {{ decision: 'skip' | 'build', reason: string }}
 */
export function decide({ env, ref, message, changedFiles }) {
  if (env === 'production') return { decision: 'build', reason: 'production deploy' }
  if (ref === 'main') return { decision: 'build', reason: 'ref main' }
  if (typeof message === 'string' && message.includes('[wip]') && ref !== 'qa') {
    return { decision: 'skip', reason: '[wip] commit on a task branch' }
  }
  if (!Array.isArray(changedFiles)) {
    return { decision: 'build', reason: 'changed files unknown (no previous SHA or diff failed)' }
  }
  if (changedFiles.length === 0) {
    return { decision: 'build', reason: 'no changed files reported' }
  }
  if (changedFiles.every(isDocsOnlyPath)) {
    return { decision: 'skip', reason: `docs-only change (${changedFiles.length} file(s))` }
  }
  return { decision: 'build', reason: 'code change' }
}

/**
 * Files changed between prevSha and sha, or null when unknown. `run(args)`
 * runs git with those args and returns stdout (throws on failure); it is
 * injectable for tests. On a failed diff it tries one quiet
 * `git fetch --depth=50` (shallow clone) and diffs again.
 */
export function changedFilesBetween({ prevSha, sha, run }) {
  if (!prevSha || !sha) return null
  const diff = () =>
    run(['diff', '--name-only', prevSha, sha])
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  try {
    return diff()
  } catch {
    try {
      run(['fetch', '--quiet', '--depth=50', 'origin'])
      return diff()
    } catch {
      return null
    }
  }
}

function gitRun(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
}

/**
 * Returns the process exit code: 0 = skip, 1 = build.
 * @param {Record<string, string | undefined>} [e]
 * @param {(args: string[]) => string} [run]
 */
export function main(e = process.env, run = gitRun) {
  let result
  try {
    const changedFiles = changedFilesBetween({
      prevSha: e.VERCEL_GIT_PREVIOUS_SHA,
      sha: e.VERCEL_GIT_COMMIT_SHA,
      run,
    })
    result = decide({
      env: e.VERCEL_ENV,
      ref: e.VERCEL_GIT_COMMIT_REF,
      message: e.VERCEL_GIT_COMMIT_MESSAGE,
      changedFiles,
    })
  } catch (err) {
    result = { decision: 'build', reason: `unexpected error: ${err && err.message}` }
  }
  console.log(`vercel-ignore-build: ${result.decision.toUpperCase()} (${result.reason})`)
  return result.decision === 'skip' ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
