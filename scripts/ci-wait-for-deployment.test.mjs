// Selection logic of e2e/ci-wait-for-deployment.mjs (handoff 11 Dec): two PRs
// sharing one head SHA picked the other branch's Vercel deployment. With the
// optional <ref> argument only that branch's deployment is accepted; without
// it, behaviour is unchanged (any non-production deployment of the SHA).
// No network. Run with:
//
//   node scripts/ci-wait-for-deployment.test.mjs
//
// Fails on origin/qa (pickDeployment not exported).
import assert from "node:assert/strict";
import * as mod from "../e2e/ci-wait-for-deployment.mjs";

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const pickDeployment = mod.pickDeployment;
assert.equal(typeof pickDeployment, "function", "e2e/ci-wait-for-deployment.mjs must export pickDeployment");

const prod = { id: 1, ref: "main", environment: "Production" };
const prodBranch = { id: 2, ref: "fix/a", environment: "Production – aforaudience" };
const previewA = { id: 3, ref: "fix/a", environment: "Preview" };
const previewB = { id: 4, ref: "fix/b", environment: "Preview – aforaudience" };
const noEnv = { id: 5, ref: "qa" };
const all = [prod, prodBranch, previewA, previewB, noEnv];
const ids = (list) => list.map((d) => d.id);

test("no ref: every non-production deployment, in API order (unchanged behaviour)", () => {
  assert.deepEqual(ids(pickDeployment(all)), [3, 4, 5]);
  assert.deepEqual(ids(pickDeployment(all, "")), [3, 4, 5]);
});
test("ref given: only that branch's deployment", () => {
  assert.deepEqual(ids(pickDeployment(all, "fix/a")), [3]);
  assert.deepEqual(ids(pickDeployment(all, "fix/b")), [4]);
});
test("ref given: production of that branch is still skipped", () => {
  assert.deepEqual(ids(pickDeployment([prodBranch], "fix/a")), []);
});
test("ref given but no deployment for it yet: none (keep waiting)", () => {
  assert.deepEqual(ids(pickDeployment(all, "fix/c")), []);
});
test("ref match is exact (no prefix match)", () => {
  assert.deepEqual(ids(pickDeployment(all, "fix")), []);
});
test("empty / missing list", () => {
  assert.deepEqual(pickDeployment([], "fix/a"), []);
  assert.deepEqual(pickDeployment(undefined), []);
});

console.log(`\n${passed} passed`);
