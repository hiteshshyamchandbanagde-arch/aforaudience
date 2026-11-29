// Load test step 2a (29 Nov 2026) - self-tests for the runner's CLI parsing:
// concurrency hard max 10, role names, scale range, resume runId format.
//   npx tsx scripts/loadtest-args.test.ts
import assert from "node:assert/strict"
import { MAX_CONCURRENCY, parseArgs } from "./loadtest/run"

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
test("defaults: smoke scale, all roles, concurrency 5", () => {
  const a = parseArgs([])
  assert.equal(a.scale, 0.001)
  assert.equal(a.concurrency, 5)
  assert.deepEqual([...a.roles].sort(), ["artist", "audience", "organiser", "venue"])
  assert.equal(a.resume, null)
})
test("concurrency hard max is 10", () => {
  assert.equal(MAX_CONCURRENCY, 10)
  assert.equal(parseArgs(["--concurrency", "10"]).concurrency, 10)
  assert.throws(() => parseArgs(["--concurrency", "11"]), /1\.\.10/)
  assert.throws(() => parseArgs(["--concurrency", "0"]))
})
test("roles are parsed and unknown roles refused", () => {
  assert.deepEqual(parseArgs(["--roles", "artist, audience"]).roles, ["artist", "audience"])
  assert.throws(() => parseArgs(["--roles", "admin"]), /unknown role/)
})
test("scale outside (0,1] is refused", () => {
  assert.throws(() => parseArgs(["--scale", "1.5"]))
  assert.throws(() => parseArgs(["--scale", "abc"]))
})
test("resume takes a well-formed runId only", () => {
  assert.equal(parseArgs(["--resume", "ab12c"]).resume, "ab12c")
  assert.throws(() => parseArgs(["--resume", "../x"]))
})
console.log(`\n${passed} passed`)
