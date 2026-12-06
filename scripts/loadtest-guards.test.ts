// Load test step 2a (29 Nov 2026) - self-tests for scripts/loadtest/guards.ts:
// the runner must refuse prod hosts/refs and accept only QA or a preview.
//   npx tsx scripts/loadtest-guards.test.ts
import assert from "node:assert/strict"
import { assertLoadTestTarget, checkDatabaseUrl, checkTargetUrl } from "./loadtest/guards"

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const QA_DB = "postgresql://postgres.nqiyrypmjtogoocerxtu:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres"
const PROD_DB = "postgresql://postgres.cncumfwwnjcwacggrgsr:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres"

test("QA host is accepted", () => assert.equal(checkTargetUrl("https://qa.aforaudience.com").ok, true))
test("project preview host is accepted", () =>
  assert.equal(checkTargetUrl("https://aforaudience-git-feat-x-team.vercel.app").ok, true))
test("prod apex host is refused", () => assert.equal(checkTargetUrl("https://aforaudience.com").ok, false))
test("prod www host is refused", () => assert.equal(checkTargetUrl("https://www.aforaudience.com/login").ok, false))
test("prod host refused case-insensitively", () => assert.equal(checkTargetUrl("https://WWW.AforAudience.com").ok, false))
test("other vercel projects are refused", () => assert.equal(checkTargetUrl("https://someone-else.vercel.app").ok, false))
test("look-alike QA host is refused", () => assert.equal(checkTargetUrl("https://qa.aforaudience.com.evil.io").ok, false))
test("http is refused", () => assert.equal(checkTargetUrl("http://qa.aforaudience.com").ok, false))
test("missing / invalid URL is refused", () => {
  assert.equal(checkTargetUrl(undefined).ok, false)
  assert.equal(checkTargetUrl("not a url").ok, false)
})
test("QA DB ref is accepted", () => assert.equal(checkDatabaseUrl(QA_DB).ok, true))
test("prod DB ref is refused", () => assert.equal(checkDatabaseUrl(PROD_DB).ok, false))
test("DB with both refs is refused", () => assert.equal(checkDatabaseUrl(QA_DB + "?x=cncumfwwnjcwacggrgsr").ok, false))
test("unknown DB is refused", () => assert.equal(checkDatabaseUrl("postgresql://localhost/afa").ok, false))
test("missing DB is refused", () => assert.equal(checkDatabaseUrl(undefined).ok, false))
test("assert returns origin for QA + QA DB", () =>
  assert.equal(assertLoadTestTarget({ LOADTEST_BASE_URL: "https://qa.aforaudience.com/", DATABASE_URL: QA_DB }), "https://qa.aforaudience.com"))
test("assert throws for prod target even with QA DB", () =>
  assert.throws(() => assertLoadTestTarget({ LOADTEST_BASE_URL: "https://aforaudience.com", DATABASE_URL: QA_DB }), /PRODUCTION/))
test("assert throws for QA target with prod DB", () =>
  assert.throws(() => assertLoadTestTarget({ LOADTEST_BASE_URL: "https://qa.aforaudience.com", DATABASE_URL: PROD_DB }), /PROD/))

console.log(`\n${passed} passed`)
