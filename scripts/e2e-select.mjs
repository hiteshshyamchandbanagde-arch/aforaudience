#!/usr/bin/env node
// Smart e2e selection by risk tier (Hitesh, 6 Dec 2026). Map: e2e/impact-map.json.
//
//   Tier 0: no e2e (every changed file is tier0: docs, unit tests, ...)
//   Tier 1: the touched areas' specs + the smoke tests
//   Tier 2: the full suite (needs Hitesh's OK via the `e2e:approved` label)
//
// Rules, in order: any file in tier2 (glob, or keyword on src/ + prisma/ paths) -> 2; any file matched by
// nothing -> 2 (fail safe); all files tier0 -> 0; else 1.
// Labels: `e2e:full` -> 2; `e2e:skip` -> 0 only if added by HITESH, else ignored;
// `e2e:preview-only` (HITESH only) -> a computed 2 becomes 1, never lowers 1/0, `e2e:full` wins.
//
// CLI:  node scripts/e2e-select.mjs [--base origin/qa] [--head HEAD] [--files a b ...]
//       env PR_NUMBER + GITHUB_REPOSITORY + GITHUB_TOKEN -> reads the PR's labels.
// Prints JSON to stdout; when GITHUB_OUTPUT is set also writes tier, specs, specs_both, specs_phone,
// smoke_specs, smoke_grep, approved and reason (multi-line) there.
// Tier 1 short test: specs_both = changed specs + desktop-only specs (map.desktopOnly, also read by
// playwright.config.ts), run in both projects; specs_phone = the other area specs, run with
// --project=mobile-chrome. map.nightOnly specs are left out unless they or their runWhen files changed.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const HITESH = "hiteshshyamchandbanagde-arch";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_MAP_PATH = join(ROOT, "e2e/impact-map.json");
// e2e:preview-only (Hitesh, 12 Dec 2026): brand / new-logo / header changes always run these specs.
export const BRAND_PATHS = ["src/components/brand/**", "src/lib/new-logo-preview.ts", "src/components/**/{HomeHeader,SiteNav,MobileTopBar}.tsx"];
export const BRAND_SPECS = ["e2e/new-logo-preview.spec.ts", "e2e/brand-logo.spec.ts", "e2e/newlogo-icons.spec.ts"];

/** Glob -> RegExp. Supports **, *, ?, {a,b}; everything else is literal (so "(public)" works). */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") { i++; re += "(?:.*/)?"; } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      if (end < 0) { re += "\\{"; continue; }
      re += "(?:" + glob.slice(i + 1, end).split(",").map((p) => globToRegExp(p).source.slice(1, -1)).join("|") + ")";
      i = end;
    } else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$");
}

export const matchGlob = (file, glob) => globToRegExp(glob).test(file);

/** gitignore-style list: last matching entry wins, "!glob" un-matches. Returns the matching glob or null. */
export function matchList(file, globs) {
  let hit = null;
  for (const g of globs) {
    if (g.startsWith("!")) { if (matchGlob(file, g.slice(1))) hit = null; }
    else if (matchGlob(file, g)) hit = g;
  }
  return hit;
}

/** Every repo file (relative, "/"-separated), skipping node_modules and dot-dirs. */
export function listRepoFiles(root = ROOT, sub = "e2e") {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p); else out.push(relative(root, p).split("\\").join("/"));
    }
  };
  if (existsSync(join(root, sub))) walk(join(root, sub));
  return out;
}

export const expandGlob = (glob, files) => files.filter((f) => matchGlob(f, glob));

/**
 * @param {string[]} changed  changed paths
 * @param {object} map        impact map
 * @param {{labels?: {name: string, actor?: string}[], repoFiles?: string[]}} opts
 */
export function classify(changed, map, opts = {}) {
  const labels = opts.labels ?? [];
  const repoFiles = opts.repoFiles ?? listRepoFiles();
  const keywords = map.tier2Keywords ? new RegExp(map.tier2Keywords, "i") : null;
  const reason = [];
  let anyTier2 = false;
  let allTier0 = true;
  const specGlobs = new Set();
  const selfSpecs = new Set();

  for (const file of changed) {
    const t2 = matchList(file, map.tier2 ?? []);
    if (t2) { anyTier2 = true; allTier0 = false; reason.push(`${file}: tier2 (${t2})`); continue; }
    // Keywords (booking|payment|...) apply only to app code (map.tier2KeywordPaths: src/, prisma/),
    // never to tier0 files, specs, docs or scripts: a spec or doc about bookings is not a booking change.
    const t0 = matchList(file, map.tier0 ?? []);
    const kwScope = !map.tier2KeywordPaths || matchList(file, map.tier2KeywordPaths);
    const kw = !t0 && kwScope && keywords && file.match(keywords);
    if (kw) { anyTier2 = true; allTier0 = false; reason.push(`${file}: tier2 (keyword "${kw[0]}")`); continue; }
    if (t0) { reason.push(`${file}: tier0 (${t0})`); continue; }
    allTier0 = false;
    const self = matchList(file, map.selfSpecs ?? []);
    if (self) {
      const spec = file.replace(/-snapshots\/.*$/, "");
      selfSpecs.add(spec);
      reason.push(`${file}: tier1 (changed spec ${spec})`);
      continue;
    }
    const areas = (map.areas ?? []).filter((a) => matchList(file, a.paths));
    if (areas.length) {
      for (const a of areas) for (const s of a.specs) specGlobs.add(s);
      reason.push(`${file}: tier1 (area ${areas.map((a) => a.name).join(", ")})`);
      continue;
    }
    anyTier2 = true;
    reason.push(`${file}: tier2 (matched by no rule: fail safe)`);
  }

  let tier = anyTier2 ? 2 : allTier0 ? 0 : 1;
  if (changed.length === 0) reason.push("no changed files: tier0");

  const names = new Set(labels.map((l) => l.name));
  if (names.has("e2e:full")) { tier = 2; reason.push("label e2e:full: tier2"); }
  else {
    const skip = labels.filter((l) => l.name === "e2e:skip");
    if (skip.length) {
      if (skip.some((l) => l.actor === HITESH)) { tier = 0; reason.push(`label e2e:skip by ${HITESH}: tier0`); }
      else reason.push(`label e2e:skip ignored: added by ${skip.map((l) => l.actor ?? "unknown").join(", ")}, not ${HITESH}`);
    }
  }
  // e2e:preview-only: every behaviour change is behind a preview flag (e.g. ?newlogo=1), flag-OFF unchanged.
  // Only lowers a computed tier 2 (never 1/0) and never beats e2e:full (checked above). A qa->main release
  // never reaches here: e2e-preview.yml forces tier 2 for base main before calling this script - keep it so.
  let previewOnly = false;
  const preview = labels.filter((l) => l.name === "e2e:preview-only");
  if (preview.length && !names.has("e2e:full")) {
    if (!preview.some((l) => l.actor === HITESH)) {
      reason.push(`label e2e:preview-only ignored: added by ${preview.map((l) => l.actor ?? "unknown").join(", ")}, not ${HITESH}`);
    } else if (tier === 2) {
      tier = 1;
      previewOnly = true;
      reason.push(`label e2e:preview-only by ${HITESH}: tier2 -> tier1 (change is behind a preview flag)`);
    }
  }

  const specs = new Set();
  const smokeSpecs = new Set();
  let smokeGrep = "";
  if (tier === 1) {
    for (const g of specGlobs) for (const f of expandGlob(g, repoFiles)) specs.add(f);
    for (const s of selfSpecs) if (repoFiles.includes(s)) specs.add(s);
    if (previewOnly && changed.some((f) => matchList(f, BRAND_PATHS))) for (const s of BRAND_SPECS) specs.add(s);
    for (const s of map.smoke ?? []) smokeSpecs.add(s.spec);
    smokeGrep = (map.smoke ?? []).map((s) => s.grep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  }
  // Short test (batch 1, 24 Dec 2026): split specs into specs_both (changed specs + desktop-only specs, run
  // in both projects) and specs_phone (the rest, run with --project=mobile-chrome). Night-only specs are left
  // out unless the spec itself changed or a file in its runWhen changed. specs itself is unchanged.
  const specsBoth = [];
  const specsPhone = [];
  const night = [];
  for (const s of [...specs].sort()) {
    const changedSelf = selfSpecs.has(s);
    const rule = (map.nightOnly ?? []).find((n) => matchGlob(s, n.spec));
    if (rule && !changedSelf) {
      const runWhen = rule.runWhen.flatMap((g) => (g === "@brand" ? BRAND_PATHS : [g]));
      if (!changed.some((f) => runWhen.some((g) => matchGlob(f, g)))) { night.push(s); continue; }
    }
    if (changedSelf || matchList(s, map.desktopOnly ?? [])) specsBoth.push(s); else specsPhone.push(s);
  }
  if (night.length) reason.push(`left to the night (night-only, no matching change): ${night.join(" ")}`);
  return {
    tier,
    approved: names.has("e2e:approved"),
    specs: [...specs].sort(),
    specsBoth,
    specsPhone,
    nightOnly: night,
    smokeSpecs: [...smokeSpecs].sort(),
    smokeGrep,
    reason,
  };
}

function git(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

async function gh(path) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`GitHub API ${path}: ${res.status}`);
  return res.json();
}

/** Current PR labels, each with the login of whoever added it last (issue events API). */
export async function fetchLabels(repo, pr) {
  const current = (await gh(`/repos/${repo}/issues/${pr}/labels`)).map((l) => l.name);
  const events = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await gh(`/repos/${repo}/issues/${pr}/events?per_page=100&page=${page}`);
    events.push(...batch);
    if (batch.length < 100) break;
  }
  return current.map((name) => {
    const added = events.filter((e) => e.event === "labeled" && e.label?.name === name).pop();
    return { name, actor: added?.actor?.login };
  });
}

async function main(argv) {
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  let files;
  const fi = argv.indexOf("--files");
  if (fi >= 0) files = argv.slice(fi + 1).filter((f) => !f.startsWith("--"));
  else {
    const base = arg("--base", "origin/qa");
    const head = arg("--head", "HEAD");
    files = git(["diff", "--name-only", `${base}...${head}`]).split("\n").filter(Boolean);
  }
  const map = JSON.parse(readFileSync(arg("--map", DEFAULT_MAP_PATH), "utf8"));
  let labels = [];
  const { PR_NUMBER, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  if (PR_NUMBER && GITHUB_REPOSITORY && GITHUB_TOKEN) labels = await fetchLabels(GITHUB_REPOSITORY, PR_NUMBER);
  const result = classify(files, map, { labels });
  console.log(JSON.stringify({ files, labels, ...result }, null, 2));
  if (process.env.GITHUB_OUTPUT) {
    const eof = `EOF_${Date.now()}`;
    appendFileSync(process.env.GITHUB_OUTPUT, [
      `tier=${result.tier}`,
      `approved=${result.approved}`,
      `specs=${result.specs.join(" ")}`,
      `specs_both=${result.specsBoth.join(" ")}`,
      `specs_phone=${result.specsPhone.join(" ")}`,
      `smoke_specs=${result.smokeSpecs.join(" ")}`,
      `smoke_grep=${result.smokeGrep}`,
      `reason<<${eof}`, ...result.reason, eof, "",
    ].join("\n"));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1); });
}
