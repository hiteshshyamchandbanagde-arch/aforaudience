#!/usr/bin/env node
// Batch 3 item 3 (24 Dec 2026): Vercel runs crons on production only, so QA
// never ran the hourly job. This calls /api/cron/post-show-rating-prompts on a
// given base URL with CRON_SECRET from the environment, prints the counters and
// exits non-zero on anything but HTTP 200. A production URL is refused unless
// --allow-production is passed. The GitHub workflow that calls it is added by chat.
//
//   CRON_SECRET=... node scripts/run-cron.mjs https://qa.aforaudience.com
//   CRON_SECRET=... node scripts/run-cron.mjs --base-url http://localhost:3000
//
// Self-test: npx tsx scripts/run-cron.test.ts
import { pathToFileURL } from "node:url";

export const CRON_PATH = "/api/cron/post-show-rating-prompts";
export const PRODUCTION_HOSTS = ["aforaudience.com", "www.aforaudience.com", "aforaudience.vercel.app"];

/** True when the URL's host is the production site. */
export function isProductionUrl(baseUrl) {
  let host;
  try {
    host = new URL(baseUrl).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return false;
  }
  return PRODUCTION_HOSTS.includes(host);
}

export function parseArgs(argv) {
  const out = { baseUrl: null, allowProduction: false, timeoutMs: 120_000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--allow-production") out.allowProduction = true;
    else if (a === "--base-url") out.baseUrl = argv[++i] ?? null;
    else if (a === "--timeout-sec") out.timeoutMs = Number(argv[++i]) * 1000;
    else if (!a.startsWith("--") && !out.baseUrl) out.baseUrl = a;
    else throw new Error(`unknown argument: ${a}`);
  }
  return out;
}

/** Flattens the JSON counters into "key: value" lines (nested keys joined by "."). */
export function formatCounters(body, prefix = "") {
  if (body === null || typeof body !== "object") return [`${prefix || "body"}: ${String(body)}`];
  const lines = [];
  for (const [k, v] of Object.entries(body)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) lines.push(...formatCounters(v, key));
    else lines.push(`${key}: ${Array.isArray(v) ? JSON.stringify(v) : String(v)}`);
  }
  return lines;
}

/**
 * Runs the cron once. Returns the exit code (0 only on HTTP 200).
 * fetchImpl, env and log are injectable for the self-test.
 */
export async function main(argv, { fetchImpl = globalThis.fetch, env = process.env, log = console.log, err = console.error } = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    err(`run-cron: ${e.message}`);
    return 2;
  }
  const baseUrl = args.baseUrl || env.CRON_BASE_URL;
  if (!baseUrl) {
    err("run-cron: give a base URL (first argument, --base-url or CRON_BASE_URL)");
    return 2;
  }
  let url;
  try {
    const u = new URL(baseUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("bad protocol");
    url = new URL(CRON_PATH, u.origin).toString();
  } catch {
    err(`run-cron: not a valid http(s) URL: ${baseUrl}`);
    return 2;
  }
  if (isProductionUrl(baseUrl) && !args.allowProduction) {
    err(`run-cron: refusing the production URL ${baseUrl} (pass --allow-production to run it there on purpose)`);
    return 3;
  }
  const secret = env.CRON_SECRET;
  if (!secret) {
    err("run-cron: CRON_SECRET is not set");
    return 2;
  }
  let res;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      headers: { authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(args.timeoutMs),
    });
  } catch (e) {
    err(`run-cron: request to ${url} failed: ${e?.message ?? e}`);
    return 1;
  }
  const text = await res.text().catch(() => "");
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (res.status !== 200) {
    err(`run-cron: ${url} answered HTTP ${res.status}: ${typeof body === "string" ? body.slice(0, 500) : JSON.stringify(body)}`);
    return 1;
  }
  log(`run-cron: ${url} HTTP 200`);
  for (const line of formatCounters(body)) log(`  ${line}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
