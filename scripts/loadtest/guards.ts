// Load test step 2a (29 Nov 2026) - hard guards for the organic account
// runner. Pure module (no imports) so scripts/loadtest-guards.test.ts runs
// without a DB or network. run.ts calls assertLoadTestTarget() before it
// builds any HTTP client or DB pool.

export const QA_PROJECT_REF = "nqiyrypmjtogoocerxtu"
export const PROD_PROJECT_REF = "cncumfwwnjcwacggrgsr"
export const QA_HOST = "qa.aforaudience.com"
export const PROD_HOSTS = ["aforaudience.com", "www.aforaudience.com"] as const
// Vercel previews of this project: <project>-<hash>-<team>.vercel.app or
// <project>-git-<branch>-<team>.vercel.app. Must start with the project name.
const PREVIEW_HOST = /^aforaudience-[a-z0-9-]+\.vercel\.app$/

export type GuardResult = { ok: true; host: string } | { ok: false; reason: string }

export function checkTargetUrl(baseUrl: string | undefined): GuardResult {
  if (!baseUrl) return { ok: false, reason: "LOADTEST_BASE_URL is not set" }
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    return { ok: false, reason: "LOADTEST_BASE_URL is not a valid URL" }
  }
  const host = url.hostname.toLowerCase()
  if ((PROD_HOSTS as readonly string[]).includes(host)) return { ok: false, reason: `target ${host} is PRODUCTION` }
  if (url.protocol !== "https:") return { ok: false, reason: "target must be https" }
  if (host === QA_HOST || PREVIEW_HOST.test(host)) return { ok: true, host }
  return { ok: false, reason: `target ${host} is not ${QA_HOST} or an aforaudience-*.vercel.app preview` }
}

export function checkDatabaseUrl(dbUrl: string | undefined): GuardResult {
  if (!dbUrl) return { ok: false, reason: "DATABASE_URL is not set" }
  if (dbUrl.includes(PROD_PROJECT_REF)) return { ok: false, reason: "DATABASE_URL points at the PROD Supabase project" }
  const lower = dbUrl.toLowerCase()
  for (const h of PROD_HOSTS) {
    if (lower.includes(`@${h}`) || lower.includes(`//${h}`)) return { ok: false, reason: `DATABASE_URL mentions prod host ${h}` }
  }
  if (!dbUrl.includes(QA_PROJECT_REF)) return { ok: false, reason: "DATABASE_URL does not reference the QA Supabase project" }
  return { ok: true, host: "qa-db" }
}

/** Both guards; throws with every reason so nothing runs on a bad target. */
export function assertLoadTestTarget(env: { LOADTEST_BASE_URL?: string; DATABASE_URL?: string }): string {
  const t = checkTargetUrl(env.LOADTEST_BASE_URL)
  const d = checkDatabaseUrl(env.DATABASE_URL)
  const reasons = [t, d].filter((r): r is { ok: false; reason: string } => !r.ok).map((r) => r.reason)
  if (reasons.length) throw new Error(`[loadtest] refusing to run: ${reasons.join("; ")}`)
  return new URL(env.LOADTEST_BASE_URL as string).origin
}
