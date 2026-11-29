// Load test step 2a (29 Nov 2026) - results for the organic account runner:
// one JSONL line per step, plus results.csv and summary.json at the end.
// Pure helpers (csvRow / summarise / redact) are self-tested in
// scripts/loadtest-results.test.ts; ResultsWriter does the file I/O.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export type StepStatus = "PASS" | "FAIL" | "BLOCKED" | "SKIPPED"
export interface StepResult {
  runId: string
  account: string
  role: string
  step: string
  status: StepStatus
  httpStatus: number | null
  ms: number
  error: string | null
  endpoint?: string
  retried?: number
  note?: string
}

export const CSV_COLUMNS = ["runId", "account", "role", "step", "status", "httpStatus", "ms", "endpoint", "retried", "note", "error"] as const

/** Strips anything token/password/cookie-like and truncates to 300 chars. */
export function redact(msg: string | null | undefined, secrets: string[] = []): string | null {
  if (msg == null || msg === "") return null
  let s = String(msg)
  for (const sec of secrets) if (sec && sec.length >= 4) s = s.split(sec).join("[redacted]")
  s = s
    .replace(/\b[a-f0-9]{32,}\b/gi, "[redacted]")
    .replace(/(token|password|secret|cookie|csrf\w*)(["']?\s*[:=]\s*["']?)[^\s"',&;]+/gi, "$1$2[redacted]")
  return s.length > 300 ? s.slice(0, 297) + "..." : s
}

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ""
  const s = String(v)
  return /[",\r\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s
}
export function csvRow(r: StepResult): string {
  return CSV_COLUMNS.map((c) => csvCell((r as unknown as Record<string, unknown>)[c])).join(",")
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[i]
}

export interface Summary {
  runId: string
  totalSteps: number
  byRoleStep: Record<string, Record<string, Record<StepStatus, number>>>
  latencyByEndpoint: Record<string, { n: number; p50: number; p95: number; max: number }>
  failures: { step: string; status: StepStatus; httpStatus: number | null; error: string | null; count: number }[]
  accountsByRole: Record<string, { total: number; complete: number }>
}

export const FINAL_STEP = "done"

export function summarise(runId: string, rows: StepResult[]): Summary {
  const byRoleStep: Summary["byRoleStep"] = {}
  const lat: Record<string, number[]> = {}
  const fail = new Map<string, Summary["failures"][number]>()
  const accounts: Record<string, Set<string>> = {}
  const complete: Record<string, Set<string>> = {}
  for (const r of rows) {
    const rs = (byRoleStep[r.role] ??= {})
    const st = (rs[r.step] ??= { PASS: 0, FAIL: 0, BLOCKED: 0, SKIPPED: 0 })
    st[r.status]++
    ;(accounts[r.role] ??= new Set()).add(r.account)
    if (r.step === FINAL_STEP && r.status === "PASS") (complete[r.role] ??= new Set()).add(r.account)
    if (r.endpoint && r.httpStatus !== null) (lat[r.endpoint] ??= []).push(r.ms)
    if (r.status === "FAIL" || r.status === "BLOCKED") {
      const k = `${r.step}|${r.status}|${r.httpStatus}|${r.error}`
      const f = fail.get(k)
      if (f) f.count++
      else fail.set(k, { step: r.step, status: r.status, httpStatus: r.httpStatus, error: r.error, count: 1 })
    }
  }
  const latencyByEndpoint: Summary["latencyByEndpoint"] = {}
  for (const [ep, ms] of Object.entries(lat)) {
    const s = [...ms].sort((a, b) => a - b)
    latencyByEndpoint[ep] = { n: s.length, p50: percentile(s, 50), p95: percentile(s, 95), max: s[s.length - 1] }
  }
  const accountsByRole: Summary["accountsByRole"] = {}
  for (const [role, set] of Object.entries(accounts)) accountsByRole[role] = { total: set.size, complete: complete[role]?.size ?? 0 }
  return {
    runId,
    totalSteps: rows.length,
    byRoleStep,
    latencyByEndpoint,
    failures: [...fail.values()].sort((a, b) => b.count - a.count),
    accountsByRole,
  }
}

export class ResultsWriter {
  readonly dir: string
  private readonly jsonl: string
  constructor(baseDir: string, readonly runId: string, private readonly secrets: string[] = []) {
    this.dir = join(baseDir, runId)
    mkdirSync(this.dir, { recursive: true })
    this.jsonl = join(this.dir, "results.jsonl")
  }
  /** Appends synchronously so a killed job still has every finished step. */
  write(r: StepResult) {
    const clean = { ...r, error: redact(r.error, this.secrets), note: r.note ? redact(r.note, this.secrets) ?? undefined : undefined }
    appendFileSync(this.jsonl, JSON.stringify(clean) + "\n")
  }
  readAll(): StepResult[] {
    if (!existsSync(this.jsonl)) return []
    return readFileSync(this.jsonl, "utf8")
      .split("\n")
      .filter(Boolean)
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as StepResult]
        } catch {
          return [] // a half-written last line from a killed job
        }
      })
  }
  /** Accounts whose final step passed - skipped on --resume. */
  completedAccounts(): Set<string> {
    return new Set(this.readAll().filter((r) => r.step === FINAL_STEP && r.status === "PASS").map((r) => r.account))
  }
  finish(): Summary {
    const rows = this.readAll()
    writeFileSync(join(this.dir, "results.csv"), [CSV_COLUMNS.join(","), ...rows.map(csvRow)].join("\n") + "\n")
    const summary = summarise(this.runId, rows)
    writeFileSync(join(this.dir, "summary.json"), JSON.stringify(summary, null, 2) + "\n")
    return summary
  }
}
