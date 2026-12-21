// GEN-2612-011: decision + API-error handling of scripts/ci-wait-dev-runs.mjs
// (the nightly e2e gate waits while cc-autopilot / e2e-preview runs are busy).
// No network: the fetcher is injected. Run with:
//
//   node scripts/ci-wait-dev-runs.test.mjs
//
// Fails on origin/qa (scripts/ci-wait-dev-runs.mjs does not exist there).
import assert from "node:assert/strict";
import * as mod from "./ci-wait-dev-runs.mjs";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

const { decideDevWait, fetchDevRuns, main } = mod;
assert.equal(typeof decideDevWait, "function", "must export decideDevWait");

const MIN = 60_000;
const cap = 300 * MIN;
const at = (mins, runs) => decideDevWait({ runs, startedAtMs: 0, nowMs: mins * MIN, capMs: cap });
const run = (workflowFile, status, id = 1) => ({ workflowFile, status, id, name: "x" });

await test("no runs -> go", () => {
  assert.deepEqual(at(0, []), { action: "go", busy: [] });
  assert.equal(at(0, undefined).action, "go");
});
await test("completed runs only -> go", () => {
  assert.equal(at(10, [run("cc-autopilot.yml", "completed"), run("e2e-preview.yml", "completed", 2)]).action, "go");
});
await test("cc-autopilot in_progress -> wait, named in busy", () => {
  const d = at(10, [run("cc-autopilot.yml", "in_progress", 42)]);
  assert.equal(d.action, "wait");
  assert.equal(d.busy.length, 1);
  assert.match(d.busy[0], /cc-autopilot #42 in_progress/);
});
await test("e2e-preview queued -> wait", () => {
  assert.equal(at(10, [run("e2e-preview.yml", "queued")]).action, "wait");
});
await test("every busy status counts (waiting, requested, pending)", () => {
  for (const s of ["waiting", "requested", "pending"]) assert.equal(at(1, [run("e2e-preview.yml", s)]).action, "wait", s);
});
await test("busy at cap -> timeout", () => {
  const d = at(300, [run("cc-autopilot.yml", "in_progress")]);
  assert.equal(d.action, "timeout");
  assert.equal(d.busy.length, 1);
  assert.equal(at(400, [run("cc-autopilot.yml", "in_progress")]).action, "timeout");
});
await test("busy just under cap -> wait", () => {
  assert.equal(decideDevWait({ runs: [run("cc-autopilot.yml", "queued")], startedAtMs: 0, nowMs: cap - 1, capMs: cap }).action, "wait");
});
await test("other workflow (design-tokens.yml) in_progress -> go", () => {
  assert.equal(at(10, [run("design-tokens.yml", "in_progress"), run("e2e.yml", "queued", 2)]).action, "go");
});
await test("idle at cap is still go, not timeout", () => {
  assert.equal(at(500, []).action, "go");
});

const ok = (runs) => async () => ({ ok: true, status: 200, json: async () => ({ workflow_runs: runs }) });
const silent = () => {};

await test("API error path: every query failing -> not busy (go), warnings logged", async () => {
  const logs = [];
  const runs = await fetchDevRuns({ repo: "o/r", token: "t", fetcher: async () => { throw new Error("boom"); }, log: (l) => logs.push(l) });
  assert.deepEqual(runs, []);
  assert.equal(decideDevWait({ runs, startedAtMs: 0, nowMs: 0, capMs: cap }).action, "go");
  assert.ok(logs.length > 0 && logs.every((l) => l.startsWith("::warning::")));
});
await test("API non-2xx -> not busy for that query", async () => {
  const runs = await fetchDevRuns({ repo: "o/r", fetcher: async () => ({ ok: false, status: 502, json: async () => ({}) }), log: silent });
  assert.deepEqual(runs, []);
});
await test("API returns a run -> busy (dedup by id across queries)", async () => {
  const seen = [];
  const fetcher = async (url) => {
    seen.push(url);
    return url.includes("cc-autopilot.yml") && url.includes("status=in_progress")
      ? ok([{ id: 7, status: "in_progress", display_title: "night" }])()
      : ok([])();
  };
  const runs = await fetchDevRuns({ repo: "o/r", token: "t", fetcher, log: silent });
  assert.equal(runs.length, 1);
  assert.equal(runs[0].workflowFile, "cc-autopilot.yml");
  assert.equal(seen.length, 10); // 2 workflows x 5 statuses
  assert.ok(seen.every((u) => u.startsWith("https://api.github.com/repos/o/r/actions/workflows/") && u.includes("per_page=20")));
});

await test("CLI: busy then idle -> waits once, exits 0 with notice", async () => {
  let t = 0, polls = 0;
  const logs = [];
  const fetcher = async (url) => (polls < 10 && url.includes("e2e-preview.yml") && url.includes("status=queued") ? ok([{ id: 9, status: "queued" }])() : ok([])());
  const code = await main({
    argv: ["--interval-sec", "300", "--cap-min", "300"],
    env: { GITHUB_REPOSITORY: "o/r", GH_TOKEN: "t" },
    fetcher: async (u) => { polls++; return fetcher(u); },
    now: () => t,
    sleep: async (ms) => { t += ms; },
    log: (l) => logs.push(l),
  });
  assert.equal(code, 0);
  assert.ok(logs.some((l) => /^waiting: e2e-preview #9 queued/.test(l)));
  assert.ok(logs.some((l) => l === "::notice::dev runs idle - nightly released after 5m"));
});
await test("CLI: busy forever -> timeout warning at cap, exit 0", async () => {
  let t = 0;
  const logs = [];
  const code = await main({
    argv: ["--interval-sec", "300", "--cap-min", "300"],
    env: { GITHUB_REPOSITORY: "o/r" },
    fetcher: async (u) => (u.includes("cc-autopilot.yml") && u.includes("in_progress") ? ok([{ id: 1, status: "in_progress" }])() : ok([])()),
    now: () => t,
    sleep: async (ms) => { t += ms; },
    log: (l) => logs.push(l),
  });
  assert.equal(code, 0);
  assert.ok(logs.some((l) => /^::warning::waited 300m \(cap\) - running nightly anyway; still busy: cc-autopilot #1 in_progress/.test(l)));
});

console.log(`\n${passed} passed`);
