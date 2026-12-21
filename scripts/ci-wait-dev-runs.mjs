#!/usr/bin/env node
// GEN-2612-011 (Hitesh, 21 Dec 2026): the nightly e2e run shares the
// e2e-qa-shared-fixtures queue with PR runs, and GitHub keeps only the NEWEST
// pending run per group, so a nightly queued behind the night's development
// runs can be silently cancelled. The nightly's `gate` job (outside the queue)
// runs this script: it waits while daily development (cc-autopilot.yml or
// e2e-preview.yml) is running, then lets the e2e job go.
//
//   node scripts/ci-wait-dev-runs.mjs [--interval-sec 300] [--cap-min 300]
//
// Env: GH_TOKEN, GITHUB_REPOSITORY. Never exits non-zero on API trouble: any
// API error counts as "not busy" for that query, so a broken API never blocks
// the nightly forever. At the cap the nightly runs anyway.
// Self-test: node scripts/ci-wait-dev-runs.test.mjs
import { pathToFileURL } from "node:url";

export const DEV_WORKFLOWS = ["cc-autopilot.yml", "e2e-preview.yml"];
export const BUSY_STATUSES = ["queued", "in_progress", "waiting", "requested", "pending"];

/** Short label for a run, e.g. "cc-autopilot #123 in_progress". */
export function describeRun(run) {
  const wf = String(run.workflowFile || "").replace(/\.ya?ml$/, "");
  return `${wf} #${run.id} ${run.status}${run.name ? ` (${run.name})` : ""}`;
}

/**
 * Pure decision. runs: [{ workflowFile, status, id, name }].
 * Returns { action: 'wait' | 'go' | 'timeout', busy: string[] }.
 */
export function decideDevWait({ runs, startedAtMs, nowMs, capMs }) {
  const busy = (Array.isArray(runs) ? runs : [])
    .filter((r) => r && DEV_WORKFLOWS.includes(r.workflowFile) && BUSY_STATUSES.includes(r.status))
    .map(describeRun);
  if (busy.length === 0) return { action: "go", busy };
  if (nowMs - startedAtMs >= capMs) return { action: "timeout", busy };
  return { action: "wait", busy };
}

/**
 * One poll: every dev workflow x every busy status. Any error (network,
 * non-2xx, bad JSON) counts as "not busy" for that query and is logged as a
 * ::warning::. Returns the runs found (deduplicated by id).
 */
export async function fetchDevRuns({ repo, token, fetcher = globalThis.fetch, log = console.log }) {
  const found = new Map();
  for (const workflowFile of DEV_WORKFLOWS) {
    for (const status of BUSY_STATUSES) {
      const url = `https://api.github.com/repos/${repo}/actions/workflows/${workflowFile}/runs?status=${status}&per_page=20`;
      try {
        const res = await fetcher(url, {
          headers: {
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });
        if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : "no response"}`);
        const body = await res.json();
        for (const r of body?.workflow_runs ?? []) {
          found.set(r.id, { workflowFile, status: r.status || status, id: r.id, name: r.display_title || r.name || "" });
        }
      } catch (err) {
        log(`::warning::ci-wait-dev-runs: ${workflowFile} status=${status} query failed (${err?.message || err}) - counted as not busy`);
      }
    }
  }
  return [...found.values()];
}

function readFlag(argv, name, fallback) {
  const i = argv.indexOf(name);
  if (i === -1 || i + 1 >= argv.length) return fallback;
  const n = Number(argv[i + 1]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** CLI loop. sleep/now/fetcher injectable; always resolves to exit code 0. */
export async function main({
  argv = process.argv.slice(2),
  env = process.env,
  fetcher = globalThis.fetch,
  now = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = console.log,
} = {}) {
  const intervalMs = readFlag(argv, "--interval-sec", 300) * 1000;
  const capMs = readFlag(argv, "--cap-min", 300) * 60_000;
  const repo = env.GITHUB_REPOSITORY;
  const token = env.GH_TOKEN || env.GITHUB_TOKEN;
  if (!repo) {
    log("::warning::ci-wait-dev-runs: GITHUB_REPOSITORY not set - nightly released without waiting");
    return 0;
  }
  const startedAtMs = now();
  for (;;) {
    const runs = await fetchDevRuns({ repo, token, fetcher, log });
    const nowMs = now();
    const { action, busy } = decideDevWait({ runs, startedAtMs, nowMs, capMs });
    const mins = Math.round((nowMs - startedAtMs) / 60_000);
    if (action === "go") {
      log(`::notice::dev runs idle - nightly released after ${mins}m`);
      return 0;
    }
    if (action === "timeout") {
      log(`::warning::waited ${mins}m (cap) - running nightly anyway; still busy: ${busy.join(", ")}`);
      return 0;
    }
    log(`waiting: ${busy.join(", ")}`);
    await sleep(intervalMs);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.log(`::warning::ci-wait-dev-runs: unexpected error (${err?.message || err}) - nightly released`);
      process.exit(0);
    },
  );
}
