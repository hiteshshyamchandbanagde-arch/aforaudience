// Load test step 2a (29 Nov 2026) - self-test for the runner's path
// normaliser: next.config has trailingSlash: true, so /api/x answers 308 and
// a non-following client would record every call as a failure.
//   npx tsx scripts/loadtest-http.test.ts
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { withTrailingSlash } from "./loadtest/http"

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
test("next.config still uses trailing slashes (else this helper is moot)", () =>
  assert.match(readFileSync("next.config.ts", "utf8"), /trailingSlash:\s*true/))
test("adds a slash to bare paths", () => assert.equal(withTrailingSlash("/api/auth/csrf"), "/api/auth/csrf/"))
test("keeps an existing slash", () => assert.equal(withTrailingSlash("/api/users/me/"), "/api/users/me/"))
test("puts the slash before the query string", () =>
  assert.equal(withTrailingSlash("/api/auth/verify-email?token=x"), "/api/auth/verify-email/?token=x"))
console.log(`\n${passed} passed`)
