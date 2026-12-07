// Load test step 2a (29 Nov 2026) - organic account runner. Creates load-test
// accounts the way real people do, through the website's own endpoints.
// See docs/cc-dispatches/cc-prompt-loadtest-2a-accounts.md.
//
//   LOADTEST_BASE_URL=https://qa.aforaudience.com DATABASE_URL=<QA> LOADTEST_PASSWORD=<secret> \
//     npx tsx scripts/loadtest/run.ts --scale 0.001 [--roles artist,organiser,venue,audience]
//     [--concurrency 5] [--resume <runId>] [--deadline-min 280] [--check-only]
//
// Optional: VERCEL_AUTOMATION_BYPASS_SECRET (sent as x-vercel-protection-bypass).
// Output: scripts/loadtest/out/<runId>/{results.jsonl,results.csv,summary.json}
import "dotenv/config"
import { join } from "node:path"
import { assertLoadTestTarget } from "./guards"
import { countsForScale, identityFor, LOADTEST_ADMIN_EMAIL, newRunId, RUN_ID_RE, type LtRole } from "./identity"
import { ResultsWriter, type Summary } from "./results"

export const MAX_CONCURRENCY = 10
const ALL_ROLES: LtRole[] = ["venue", "organiser", "artist", "audience"]

export interface RunArgs {
  scale: number
  roles: LtRole[]
  concurrency: number
  resume: string | null
  deadlineMin: number
  checkOnly: boolean
}

export function parseArgs(argv: string[]): RunArgs {
  const get = (k: string) => {
    const i = argv.indexOf(`--${k}`)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const scale = Number(get("scale") ?? "0.001")
  const rolesRaw = (get("roles") ?? "").trim()
  const roles = rolesRaw ? (rolesRaw.split(",").map((r) => r.trim()) as LtRole[]) : ALL_ROLES
  for (const r of roles) if (!ALL_ROLES.includes(r)) throw new Error(`unknown role ${r} (use ${ALL_ROLES.join(",")})`)
  const concurrency = Number(get("concurrency") ?? "5")
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY)
    throw new Error(`--concurrency must be 1..${MAX_CONCURRENCY} (volume test, not a stress test)`)
  const resume = (get("resume") ?? "").trim() || null
  if (resume && !RUN_ID_RE.test(resume)) throw new Error(`--resume must be a runId like ab12c`)
  const deadlineMin = Number(get("deadline-min") ?? "280")
  countsForScale(scale, roles) // validates scale
  return { scale, roles, concurrency, resume, deadlineMin, checkOnly: argv.includes("--check-only") }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  // Guards first: nothing touches the network or DB before this.
  const baseUrl = assertLoadTestTarget({ LOADTEST_BASE_URL: process.env.LOADTEST_BASE_URL, DATABASE_URL: process.env.DATABASE_URL })
  const password = process.env.LOADTEST_PASSWORD ?? ""
  if (password.length < 8) throw new Error("LOADTEST_PASSWORD (>= 8 chars) is required")
  const counts = countsForScale(args.scale, args.roles)
  console.log(`[loadtest] target ${baseUrl}, counts ${JSON.stringify(counts)}, concurrency ${args.concurrency}`)
  if (args.checkOnly) return console.log("[loadtest] --check-only: guards passed, nothing run")

  const { LtDb } = await import("./db")
  const { Client } = await import("./http")
  const { runJourney } = await import("./journey")
  const db = new LtDb(process.env.DATABASE_URL as string)
  const runId = args.resume ?? newRunId()
  const out = new ResultsWriter(join(__dirname, "out"), runId, [password, process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? ""])
  console.log(`[loadtest] runId ${runId} -> ${out.dir}`)

  let summary: Summary
  try {
    const sms = await db.smsOtpEnabled() // read only, never written
    if (sms !== false) {
      out.write({ runId, account: "-", role: "-", step: "precheck", status: "BLOCKED", httpStatus: null, ms: 0, error: `BLOCKED_SMS_ON: PlatformSettings.smsOtpEnabled=${sms}` })
      throw new Error(`smsOtpEnabled is ${sms}; the run assumes SMS OTP off`)
    }
    let admin: InstanceType<typeof Client> | null = null
    if (counts.organiser + counts.venue > 0) {
      const { ensureLoadTestAdmin } = await import("./seed-admin")
      console.log(`[loadtest] admin ${await ensureLoadTestAdmin(process.env.DATABASE_URL as string, password)}`)
      admin = new Client(baseUrl, process.env.VERCEL_AUTOMATION_BYPASS_SECRET)
      const s = await admin.signIn(LOADTEST_ADMIN_EMAIL, password)
      out.write({ runId, account: "admin", role: "admin", step: "signin", status: s.error ? "FAIL" : "PASS", httpStatus: s.status, ms: s.ms, error: s.error, endpoint: "POST /api/auth/callback/credentials" })
      if (s.error) admin = null
    }

    const done = out.completedAccounts()
    const todo = args.roles.flatMap((role) =>
      Array.from({ length: counts[role] }, (_, i) => identityFor(role, i + 1, runId)).filter((id) => !done.has(id.key)),
    )
    console.log(`[loadtest] ${todo.length} accounts to run (${done.size} already done)`)

    const deadline = Date.now() + args.deadlineMin * 60_000
    let stop = false
    const onSig = () => {
      stop = true
      console.log("[loadtest] signal: finishing in-flight accounts, then writing results")
    }
    process.on("SIGTERM", onSig)
    process.on("SIGINT", onSig)

    let cursor = 0
    let finished = 0
    const worker = async () => {
      while (!stop && cursor < todo.length) {
        if (Date.now() > deadline) {
          stop = true
          console.log("[loadtest] deadline reached: stopping cleanly (use --resume to continue)")
          break
        }
        const id = todo[cursor++]
        try {
          await runJourney(id, { runId, baseUrl, password, bypassSecret: process.env.VERCEL_AUTOMATION_BYPASS_SECRET, db, admin, resume: !!args.resume, record: (r) => out.write(r) })
        } catch (e) {
          out.write({ runId, account: id.key, role: id.role, step: "crash", status: "FAIL", httpStatus: null, ms: 0, error: e instanceof Error ? e.message : String(e) })
        }
        if (++finished % 50 === 0) console.log(`[loadtest] ${finished}/${todo.length}`)
      }
    }
    await Promise.all(Array.from({ length: args.concurrency }, worker))
  } finally {
    summary = out.finish()
    await db.close()
  }
  annotate(summary)
}

/** summary.json highlights as GitHub ::notice:: annotations (chat reads these). */
export function annotate(s: Summary) {
  console.log(`::notice title=loadtest ${s.runId}::steps=${s.totalSteps} accounts=${JSON.stringify(s.accountsByRole)}`)
  for (const [ep, l] of Object.entries(s.latencyByEndpoint)) console.log(`::notice title=latency ${ep}::n=${l.n} p50=${l.p50}ms p95=${l.p95}ms max=${l.max}ms`)
  for (const f of s.failures.slice(0, 10))
    console.log(`::notice title=${f.status} ${f.step} x${f.count}::http=${f.httpStatus} ${String(f.error ?? "").replace(/[\r\n]+/g, " ").slice(0, 200)}`)
}

if (process.argv[1]?.endsWith("run.ts")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
