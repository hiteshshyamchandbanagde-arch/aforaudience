/**
 * e2e orchestrator: the pure decision logic (20 Dec 2026).
 *
 * The orchestrator (helpers/orchestrator.ts, called from global-setup.ts)
 * runs a registry of checks before any spec:
 *   - heal:  repairs only data e2e owns (fixtures, personas' saved
 *            city/locale, fixture dates) and logs a ::warning:: naming
 *            what it fixed.
 *   - block: a condition on shared QA data the suite must not touch (data
 *            Hitesh or other humans create by hand). If it fails, global
 *            setup throws ONE message: the check, the offending rows (max
 *            5), the specs that depend on it, and the fix.
 *
 * PR #835's run (20 Dec) spent 66 min to report 6 failures caused by two
 * hand-made Mumbai events; a block check says that in one line at minute 1.
 *
 * No network, no database here, so scripts/e2e-orchestrator.test.ts can
 * test it.
 */

export type CheckKind = "heal" | "block";

/** A shared-data row a block check objects to. */
export interface OffendingRow {
  id: string;
  name: string;
  owner?: string | null;
}

/** What a check's run() reports. */
export interface CheckOutcome {
  /** heal: what it put back, one short line each. Empty = nothing to fix. */
  fixed?: string[];
  /** block: the rows that break the condition. Empty = condition holds. */
  rows?: OffendingRow[];
  /** block: the condition failed without rows to name (e.g. a switch is off). */
  failed?: boolean;
  /** block: a ready-made message (the launch-wave / Paid bookings pre-flights keep their own wording). */
  message?: string | null;
  /** The check could not run here (e.g. no QA database); says why. */
  skipped?: string;
}

export interface Check<Ctx> {
  id: string;
  kind: CheckKind;
  /** Spec files (e2e/…) that depend on it. ["*"] = the whole suite. */
  specs: string[];
  /** What must hold, in words ("Mumbai has no events"). */
  expects: string;
  /** block: how to clear it. */
  fix?: string;
  run(ctx: Ctx): Promise<CheckOutcome>;
}

export type CheckStatus = "pass" | "healed" | "blocked" | "skipped";

export interface CheckResult {
  id: string;
  kind: CheckKind;
  specs: string[];
  status: CheckStatus;
  durationMs: number;
  fixed: string[];
  rows: OffendingRow[];
  /** Total offending rows found (rows is capped at MAX_ROWS). */
  rowCount: number;
  message: string | null;
  skipped: string | null;
}

export const MAX_ROWS = 5;

export const DEFAULT_FIX = "Remove or move these rows on QA, or change the spec so it owns its data (docs/testing-rules.md T8).";

/** pass / healed / blocked / skipped for one outcome. A heal never blocks. */
export function decide(kind: CheckKind, outcome: CheckOutcome): CheckStatus {
  if (outcome.skipped) return "skipped";
  if (kind === "heal") return (outcome.fixed?.length ?? 0) > 0 ? "healed" : "pass";
  if (outcome.message || outcome.failed || (outcome.rows?.length ?? 0) > 0) return "blocked";
  return "pass";
}

/** "#id \"name\" (owner)" */
export function formatRow(r: OffendingRow): string {
  return `#${r.id} "${r.name}"${r.owner ? ` (${r.owner})` : ""}`;
}

export function toResult<Ctx>(check: Check<Ctx>, outcome: CheckOutcome, durationMs: number): CheckResult {
  const allRows = outcome.rows ?? [];
  return {
    id: check.id,
    kind: check.kind,
    specs: check.specs,
    status: decide(check.kind, outcome),
    durationMs,
    fixed: outcome.fixed ?? [],
    rows: allRows.slice(0, MAX_ROWS),
    rowCount: allRows.length,
    message: outcome.message ?? null,
    skipped: outcome.skipped ?? null,
  };
}

/**
 * The one-line block message for a blocked check:
 * which check, what it expects, the rows (max 5, "+N more"), the specs, the fix.
 * A ready-made message (pre-flights) is kept word for word.
 */
export function blockMessage<Ctx>(check: Pick<Check<Ctx>, "id" | "expects" | "fix">, result: CheckResult): string {
  if (result.message) return result.message;
  const more = result.rowCount > result.rows.length ? ` +${result.rowCount - result.rows.length} more` : "";
  const rows = result.rows.length ? ` Offending rows: ${result.rows.map(formatRow).join("; ")}${more}.` : "";
  const specs = result.specs.includes("*") ? "the whole suite" : result.specs.join(", ");
  return (
    `QA shared-data check "${check.id}" failed: expected ${check.expects}.${rows} ` +
    `Specs that depend on it: ${specs}. Fix: ${check.fix ?? DEFAULT_FIX}`
  );
}

/** The ::warning:: body for a heal that fixed something. */
export function healWarning(result: CheckResult): string {
  return `${result.id} put back data e2e owns: ${result.fixed.join("; ")}`;
}

/** One summary line for the log. */
export function summaryLine(results: CheckResult[]): string {
  const n = (s: CheckStatus) => results.filter((r) => r.status === s).length;
  const ms = results.reduce((t, r) => t + r.durationMs, 0);
  const blocked = results.filter((r) => r.status === "blocked").map((r) => r.id);
  return (
    `[e2e orchestrator] ${results.length} checks in ${ms} ms: ${n("pass")} pass, ${n("healed")} healed, ` +
    `${n("blocked")} blocked, ${n("skipped")} skipped${blocked.length ? ` (blocked: ${blocked.join(", ")})` : ""}`
  );
}

/**
 * The spec files named on the command line ("e2e/foo.spec.ts", "foo.spec"),
 * as e2e/ basenames, or null when the whole suite (or a shard of it) runs.
 */
export function selectedSpecs(argv: string[]): string[] | null {
  const specs = argv
    .filter((a) => !a.startsWith("-") && /\.spec(\.ts)?$|\.spec\.ts:\d+$/.test(a))
    .map((a) => {
      const base = a.replace(/:\d+$/, "").split("/").pop()!;
      return base.endsWith(".ts") ? base : `${base}.ts`;
    });
  return specs.length ? specs : null;
}

/**
 * Block checks only matter for the specs in this run: a Tier 1 run of three
 * specs is not stopped by shared data only another spec depends on. Heal
 * checks always run (cheap, and they only touch e2e's own data).
 */
export function isRelevant<Ctx>(check: Check<Ctx>, selected: string[] | null): boolean {
  if (check.kind === "heal" || selected === null || check.specs.includes("*")) return true;
  return check.specs.some((s) => selected.includes(s.split("/").pop()!));
}

/**
 * Runs the checks in order. Every relevant check runs (so a blocked run
 * lists every conflict at once); returns the results and the combined
 * block message (null when nothing blocked). A check that throws is not
 * caught: global setup fails with its error, as before the orchestrator.
 */
export async function runChecks<Ctx>(
  checks: Check<Ctx>[],
  ctx: Ctx,
  opts: { selected?: string[] | null; now?: () => number } = {}
): Promise<{ results: CheckResult[]; blocked: string | null }> {
  const now = opts.now ?? Date.now;
  const results: CheckResult[] = [];
  const messages: string[] = [];
  for (const check of checks) {
    if (!isRelevant(check, opts.selected ?? null)) continue;
    const started = now();
    const outcome = await check.run(ctx);
    const result = toResult(check, outcome, now() - started);
    results.push(result);
    if (result.status === "blocked") messages.push(blockMessage(check, result));
  }
  return { results, blocked: messages.length ? messages.join("\n") : null };
}
