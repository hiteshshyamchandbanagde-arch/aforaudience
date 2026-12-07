// Load test step 2a (29 Nov 2026) - self-tests for scripts/loadtest/identity.ts:
// deterministic identities, valid usernames/emails, scale maths.
//   npx tsx scripts/loadtest-identity.test.ts
import assert from "node:assert/strict"
import { USERNAME_RE } from "../src/lib/validation"
import { isSuppressedTestRecipient } from "../src/lib/email-suppress"
import { countsForScale, identityFor, newRunId, RUN_ID_RE, type LtRole } from "./loadtest/identity"

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const ROLES: LtRole[] = ["artist", "venue", "organiser", "audience"]

test("same (role, n) gives the same person in any run", () => {
  const a = identityFor("artist", 42, "abc12")
  const b = identityFor("artist", 42, "zz999")
  assert.equal(a.fullName, b.fullName)
  assert.equal(a.city, b.city)
  assert.deepEqual(a.genres, b.genres)
  assert.notEqual(a.email, b.email)
})
test("identity is stable across calls (pinned sample)", () => {
  assert.deepEqual(identityFor("audience", 1, "abc12"), identityFor("audience", 1, "abc12"))
})
test("email and username follow the agreed pattern", () => {
  const i = identityFor("organiser", 7, "abc12")
  assert.equal(i.email, "lt-org-abc12-7@loadtest.aforaudience.qa")
  assert.equal(i.username, "lt_org_7_abc12")
  assert.ok(i.orgName.length > 0)
})
test("largest usernames still pass the register rule", () => {
  for (const r of ROLES) assert.match(identityFor(r, 10000, "zzzzz").username, USERNAME_RE)
})
test("every load-test email is suppressed (never reaches Resend)", () => {
  for (const r of ROLES) assert.equal(isSuppressedTestRecipient(identityFor(r, 1, "abc12").email), true)
})
test("cities are Pune-heavy and only the agreed metros", () => {
  const counts: Record<string, number> = {}
  for (let n = 1; n <= 2000; n++) {
    const c = identityFor("audience", n, "abc12").city
    counts[c] = (counts[c] ?? 0) + 1
  }
  assert.deepEqual(Object.keys(counts).sort(), ["Bengaluru", "Delhi", "Hyderabad", "Mumbai", "Pune"])
  assert.ok(counts.Pune > 800 && counts.Pune < 1200, `Pune=${counts.Pune}`)
})
test("artists get genres and a bio; others do not", () => {
  const a = identityFor("artist", 3, "abc12")
  assert.ok(a.genres.length >= 1 && a.bio.length > 0)
  assert.equal(identityFor("audience", 3, "abc12").genres.length, 0)
})
test("bad runId / n are refused", () => {
  assert.throws(() => identityFor("artist", 1, "BAD!"))
  assert.throws(() => identityFor("artist", 0, "abc12"))
})
test("scale 1 and 0.001 give the agreed counts", () => {
  assert.deepEqual(countsForScale(1, ROLES), { artist: 1000, venue: 100, organiser: 100, audience: 10000 })
  assert.deepEqual(countsForScale(0.001, ROLES), { artist: 1, venue: 1, organiser: 1, audience: 10 })
  assert.deepEqual(countsForScale(0.5, ["artist"]), { artist: 500, venue: 0, organiser: 0, audience: 0 })
  assert.throws(() => countsForScale(2, ROLES))
  assert.throws(() => countsForScale(0, ROLES))
})
test("runIds are short and well-formed", () => {
  for (let i = 0; i < 50; i++) assert.match(newRunId(), RUN_ID_RE)
})
console.log(`\n${passed} passed`)
