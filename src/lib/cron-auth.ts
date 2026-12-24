import { timingSafeEqual } from 'node:crypto'

// Batch 1 item 3 (24 Dec 2026) - one check for every /api/cron/* route.
// Before, a route let everyone in while CRON_SECRET was unset. Now:
//   - CRON_SECRET set: only "Authorization: Bearer <CRON_SECRET>" gets in
//     (Vercel Cron sends exactly that when the variable exists);
//   - CRON_SECRET missing: refused (401), except in local development
//     (NODE_ENV=development and not on Vercel), so `next dev` still works.
// QA and production need CRON_SECRET set in Vercel, or their crons get 401.

type CronEnv = { CRON_SECRET?: string; NODE_ENV?: string; VERCEL?: string }

export function isLocalDevelopment(env: CronEnv = process.env as CronEnv): boolean {
  return env.NODE_ENV === 'development' && !env.VERCEL
}

/** True when a cron request may run. `authHeader` is the request's Authorization header. */
export function isCronAuthorized(authHeader: string | null | undefined, env: CronEnv = process.env as CronEnv): boolean {
  const secret = env.CRON_SECRET
  if (!secret) return isLocalDevelopment(env)
  if (!authHeader) return false
  const want = Buffer.from(`Bearer ${secret}`)
  const got = Buffer.from(authHeader)
  return got.length === want.length && timingSafeEqual(got, want)
}
