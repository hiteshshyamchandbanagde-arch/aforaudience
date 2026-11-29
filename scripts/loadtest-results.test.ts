// Load test step 2a (29 Nov 2026) - self-tests for scripts/loadtest/results.ts:
// CSV escaping, secret redaction, summary maths, resume set.
//   npx tsx scripts/loadtest-results.test.ts
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, appendFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { csvCell, csvRow, redact, ResultsWriter, summarise, type StepResult } from "./loadtest/results"

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const row = (o: Partial<StepResult>): StepResult => ({
  runId: "abc12", account: "artist-1", role: "artist", step: "register", status: "PASS", httpStatus: 201, ms: 100, error: null, ...o,
})

test("plain cells are unquoted", () => assert.equal(csvCell("register"), "register"))
test("null/undefined become empty", () => {
  assert.equal(csvCell(null), "")
  assert.equal(csvCell(undefined), "")
})
test("commas, quotes and newlines are quoted and doubled", () => {
  assert.equal(csvCell('a,b'), '"a,b"')
  assert.equal(csvCell('say "hi"'), '"say ""hi"""')
  assert.equal(csvCell("line1\nline2"), '"line1\nline2"')
})
test("formula-looking cells are neutralised for Excel", () => {
  assert.equal(csvCell("=SUM(A1)"), `"'=SUM(A1)"`)
  assert.equal(csvCell("-1"), `"'-1"`)
})
test("csvRow keeps column order and count", () => {
  const r = csvRow(row({ error: 'bad, "x"' }))
  assert.ok(r.startsWith("abc12,artist-1,artist,register,PASS,201,100,"))
  assert.ok(r.endsWith('"bad, ""x"""'))
})
test("redact strips hex tokens, key=value secrets, given secrets; truncates", () => {
  assert.equal(redact("token=abcdef123 failed"), "token=[redacted] failed")
  assert.ok(!redact("id " + "a".repeat(64))!.includes("aaaa"))
  assert.equal(redact("pw Hunter2!xyz used", ["Hunter2!xyz"]), "pw [redacted] used")
  assert.equal(redact("x".repeat(400))!.length, 300)
  assert.equal(redact(""), null)
})
test("summary counts per role/step, percentiles and grouped failures", () => {
  const rows = [
    row({ endpoint: "POST /api/auth/register", ms: 100 }),
    row({ account: "artist-2", endpoint: "POST /api/auth/register", ms: 300 }),
    row({ account: "artist-3", endpoint: "POST /api/auth/register", ms: 200, status: "FAIL", httpStatus: 500, error: "boom" }),
    row({ account: "artist-4", endpoint: "POST /api/auth/register", ms: 50, status: "FAIL", httpStatus: 500, error: "boom" }),
    row({ step: "done" }),
  ]
  const s = summarise("abc12", rows)
  assert.deepEqual(s.byRoleStep.artist.register, { PASS: 2, FAIL: 2, BLOCKED: 0, SKIPPED: 0 })
  assert.deepEqual(s.latencyByEndpoint["POST /api/auth/register"], { n: 4, p50: 100, p95: 300, max: 300 })
  assert.equal(s.failures.length, 1)
  assert.equal(s.failures[0].count, 2)
  assert.deepEqual(s.accountsByRole.artist, { total: 4, complete: 1 })
})
test("writer appends JSONL, tolerates a torn last line, writes CSV + summary", () => {
  const dir = mkdtempSync(join(tmpdir(), "lt-"))
  const w = new ResultsWriter(dir, "abc12", ["S3cretPass"])
  w.write(row({ error: "bad S3cretPass" }))
  w.write(row({ step: "done" }))
  appendFileSync(join(dir, "abc12", "results.jsonl"), '{"runId":"abc')
  assert.equal(w.readAll().length, 2)
  assert.equal(w.readAll()[0].error, "bad [redacted]")
  assert.deepEqual([...w.completedAccounts()], ["artist-1"])
  const s = w.finish()
  assert.equal(s.totalSteps, 2)
  const csv = readFileSync(join(dir, "abc12", "results.csv"), "utf8").trim().split("\n")
  assert.equal(csv.length, 3)
  assert.ok(csv[0].startsWith("runId,account,role,step,status"))
  assert.ok(JSON.parse(readFileSync(join(dir, "abc12", "summary.json"), "utf8")).runId === "abc12")
})
console.log(`\n${passed} passed`)
