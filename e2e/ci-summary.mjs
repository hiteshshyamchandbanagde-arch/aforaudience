// Prints a one-line result of the last Playwright run as a GitHub check-run
// annotation (and to the job summary), read from the JSON reporter's
// test-results/results.json. Run as the last step of the e2e workflows with
// `if: always()`, so the counts are readable through the GitHub API even
// when the logs and artifacts are not.
//
// It also lists the tickets the run verified (docs/testing-rules.md T5): a
// spec that verifies a ticket carries its ID in square brackets in its
// title, e.g. test("[BUG-2609-077] ...") (docs/test-coverage-map.md). A
// ticket passed when every test carrying it passed; it failed when any did.
//
// Last, one FAILURE CLASSES line when anything failed or was flaky:
// PRECONDITION / PRODUCT / INFRA / FLAKY (see the end of the file).
//
// Never changes the job's result: the Playwright step already decides that.
import fs from "node:fs";

// One file, or several (CI shards): stats, errors and suites are added up.
const files = process.argv.length > 2 ? process.argv.slice(2) : ["test-results/results.json"];
const label = process.env.E2E_SUMMARY_LABEL ?? "e2e";

function emit(level, message) {
  console.log(`::${level} title=${label}::${message}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**${label}:** ${message}\n`);
  }
}

const missing = files.filter((f) => !fs.existsSync(f));
for (const f of missing) {
  emit("error", `no ${f} was written - the suite did not start (see the global-setup error above) or the job was killed`);
}
const present = files.filter((f) => fs.existsSync(f));
if (present.length === 0) process.exit(0);

const stats = {};
const errors = [];
const suites = [];
for (const f of present) {
  const r = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const k of ["expected", "unexpected", "flaky", "skipped", "duration"]) stats[k] = (stats[k] ?? 0) + (r.stats?.[k] ?? 0);
  errors.push(...(r.errors ?? []));
  suites.push(...(r.suites ?? []));
}
const passed = stats.expected ?? 0;
const failed = stats.unexpected ?? 0;
const flaky = stats.flaky ?? 0;
const skipped = stats.skipped ?? 0;
const seconds = Math.round((stats.duration ?? 0) / 1000);
const duration = `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;

const line = `${passed} passed, ${failed} failed, ${flaky} flaky, ${skipped} skipped in ${duration}`;
if (errors.length > 0 && passed + failed + flaky === 0) {
  // A global-setup failure: no test ran at all.
  const first = String(errors[0]?.message ?? "").split("\n")[0];
  emit("error", `no tests ran - ${first}`);
} else {
  emit(failed > 0 ? "error" : flaky > 0 ? "warning" : "notice", line);
}

// Ticket IDs in brackets anywhere in a test's full title (file, describe, test).
const TICKET = /\[((?:BUG|FEAT|GEN)-\d{4}-\d{3})\]/g;

/** Every test result in the report, with its full title, its file and its last error. */
function* testsIn(suite, titles = []) {
  const path = [...titles, suite.title];
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      const last = (t.results ?? []).at(-1);
      const error = String(last?.error?.message ?? last?.errors?.[0]?.message ?? "");
      yield { title: [...path, spec.title].join(" "), status: t.status, file: spec.file ?? path[0], error };
    }
  }
  for (const child of suite.suites ?? []) yield* testsIn(child, path);
}

// expected/flaky passed (flaky on a retry); unexpected failed; skipped did not run.
const tickets = new Map();
for (const suite of suites) {
  for (const { title, status } of testsIn(suite)) {
    for (const [, id] of title.matchAll(TICKET)) {
      const t = tickets.get(id) ?? { ran: 0, failed: 0 };
      if (status === "unexpected") t.failed++;
      if (status !== "skipped") t.ran++;
      tickets.set(id, t);
    }
  }
}
const ids = [...tickets.keys()].sort();
const passedIds = ids.filter((id) => tickets.get(id).failed === 0 && tickets.get(id).ran > 0);
const failedIds = ids.filter((id) => tickets.get(id).failed > 0);
const notRunIds = ids.filter((id) => tickets.get(id).ran === 0);
if (ids.length > 0) {
  emit("notice", `TICKETS PASSED: ${passedIds.join(", ") || "none"}`);
  emit(failedIds.length > 0 ? "error" : "notice", `TICKETS FAILED: ${failedIds.join(", ") || "none"}`);
  if (notRunIds.length > 0) emit("notice", `TICKETS NOT RUN (skipped or left out): ${notRunIds.join(", ")}`);
}

// Failure classes (20 Dec 2026, e2e orchestrator): one more line, only when
// something failed or was flaky. PRECONDITION = shared QA data was not as a
// spec expected (the orchestrator's block message, or an expect labelled
// with "QA ..." / "... in QA" / "... on QA"); INFRA = the site or browser,
// not the product (navigation, test timeout, 5xx, connection); FLAKY =
// passed on a retry; PRODUCT = any other failed assertion.
const PRECONDITION = /QA shared-data check|QA pre-flight|^(?:Error: )?(?:QA |Precondition)|\b(?:in|on) QA\b/m;
const INFRA = /net::ERR_|Test timeout of \d+ms exceeded|page\.goto: |navigation|ECONNRESET|ECONNREFUSED|socket hang up|\bHTTP 5\d\d\b|Target page, context or browser has been closed/i;

function failureClass(status, error) {
  if (status === "flaky") return "FLAKY";
  const first = error.replace(/\u001b\[[0-9;]*m/g, "").split("\n").slice(0, 3).join("\n");
  if (PRECONDITION.test(first)) return "PRECONDITION";
  if (INFRA.test(first)) return "INFRA";
  return "PRODUCT";
}

const CLASSES = ["PRECONDITION", "PRODUCT", "INFRA", "FLAKY"];
const byClass = new Map(CLASSES.map((c) => [c, { count: 0, files: new Set() }]));
for (const suite of suites) {
  for (const { status, file, error } of testsIn(suite)) {
    if (status !== "unexpected" && status !== "flaky") continue;
    const c = byClass.get(failureClass(status, error));
    c.count++;
    c.files.add(String(file).split("/").pop());
  }
}
if (errors.length > 0 && passed + failed + flaky === 0) {
  // A global-setup failure: the orchestrator's block message is a precondition.
  const msg = String(errors[0]?.message ?? "");
  const c = byClass.get(PRECONDITION.test(msg) ? "PRECONDITION" : "INFRA");
  c.count++;
  c.files.add("global-setup");
}
if (CLASSES.some((k) => byClass.get(k).count > 0)) {
  const part = (k) => {
    const { count, files } = byClass.get(k);
    const names = [...files].slice(0, 5).join(", ") + (files.size > 5 ? ` +${files.size - 5} more` : "");
    return `${k} ${count}${count ? ` (${names})` : ""}`;
  };
  const real = ["PRECONDITION", "PRODUCT", "INFRA"].some((k) => byClass.get(k).count > 0);
  emit(real ? "error" : "warning", `FAILURE CLASSES: ${CLASSES.map(part).join(", ")}`);
}
