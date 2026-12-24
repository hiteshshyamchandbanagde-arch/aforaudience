# AFA Testing Rule (standing, added 3 Oct 2026)

**This rule applies to every change, every dispatch, every merge. Chat and CC both follow it. It is not re-decided per ticket.** Set by Hitesh, 3 Oct 2026. Canonical copy here; a short form is in `docs/design.md` §9.0 (rule 6).

The goal: Hitesh never has to retest something a machine can check. Every fix leaves a permanent test behind, and nothing merges unless the tests pass.

## T1. Every change leaves a permanent test
- **Bug fix:** a regression test that **fails on `origin/qa` and passes on the branch**. The handoff shows both results. If it can't be made to fail on `origin/qa` (e.g. the bug doesn't reproduce), say so; that is evidence, not a skip.
- **Logic** (money, dates, billing, permissions, status changes): unit self-tests with edge cases, added to CI.
- **UI change:** a Playwright check at 390 and 1440 for what changed, plus a screenshot baseline for each touched page.
- **CC's verification checks are never throwaway.** Every live Playwright check a dispatch runs is committed under `e2e/` as a permanent spec. "Verified live" without a committed test does not count.

## T2. Nothing merges on red
- Required before chat merges, all on the **pinned head SHA**: unit self-tests, e2e against that head's Vercel preview matched to the PR's tier (T3), checker/ratchet, `tsc`, `next build`.
- No `test.only` / `test.skip` / `describe.skip` committed. No assertion loosened, timeout raised or test deleted to make a run pass: any change to an existing test states why in the handoff, and chat reviews it.
- A test that fails **2+ times** in CI is not auto-retried further: it is either a real bug (fix it) or flaky (quarantine it with `test.fixme` **and** a Feedback ticket, in the same PR). Never silently removed.
- **Label `e2e:preview-only`** (Hitesh, 12 Dec 2026; counts only when added by Hitesh's account): a computed Tier 2 runs as Tier 1 (touched areas + smoke, plus the brand/new-logo specs when brand or header files changed). Use it only when every behaviour change is behind a preview flag (e.g. `?newlogo=1`) and the flag-OFF render is unchanged and asserted by a spec. It never lowers Tier 1/0, `e2e:full` beats it, and the full suite still runs nightly and on every qa→main release.

## T3. Tests run automatically
- Unit self-tests: every push.
- e2e: matched to the PR's tier (Tier 0 none, Tier 1 the touched area + smoke, Tier 2 full with Hitesh's OK via `e2e:approved`); unknown files → full; nightly on `qa` and every `qa`→`main` release run full (Hitesh, 6 Dec 2026; `e2e/impact-map.json`, `scripts/e2e-select.mjs`). Runs against the PR's Vercel preview, on the head of the open, ready PR. **Tests start only on command** (24 Dec 2026): a PR's e2e starts only when the label `e2e:run` is added (a push, a finished deployment or a draft never starts one); the full test starts by command after the night's merge. Bring the branch up to date with `qa` before the final run.
- **Short test (Tier 1, batch 1, 24 Dec 2026):** `scripts/e2e-select.mjs` splits the area specs into `specs_both` (specs changed in the PR, plus desktop-only specs: `desktopOnly` in `e2e/impact-map.json`, the one list `playwright.config.ts` also reads) run at both sizes, and `specs_phone` (all other selected specs) run with `--project=mobile-chrome`. Night-only specs (`nightOnly` in the map: `dashboard-i18n-*.spec.ts`, `new-logo-preview.spec.ts`, `newlogo-icons.spec.ts`) are left to the nightly unless the spec itself, a brand file, or (i18n specs) a dictionary or that role's dashboard text changed; `reason` names what was left to the night. Tier 2 and `qa`→`main` releases are unchanged.
- Vercel previews (Hitesh, 7 Dec 2026): `vercel.json`'s `ignoreCommand` (`scripts/vercel-ignore-build.sh`) skips builds for `[wip]` commits on task branches and for docs/`*.md`-only changes on any branch; production, `main`, `e2e/` and all other changes build. So a PR head must never be a `[wip]` commit, or e2e-preview has no deployment to test.
- If the nightly fails on something a Tier 0/1 PR let through, widen that area's mapping in `e2e/impact-map.json` in the same fix PR.
- Full e2e + screenshots + accessibility (axe) on key pages: **nightly against QA**, and the workflow must live where GitHub actually schedules it (the default branch). The nightly skips itself when the `qa` commit already passed, or has the same code as a merged PR head that passed e2e-preview (same code, already tested). "Run workflow" on E2E (QA) always runs.
- **A red nightly is the first item of the next session**, before any new work.

## T4. What goes to a human, and only this
Hitesh retests only what a machine can't judge: look and feel, real phones, real payments, translation quality, a brand-new feature's first use, and screenshot differences the tests flag for review. Every handoff lists its **"Human check"** items explicitly; anything not on that list is closed by the tests.

## T5. Ticket status follows the tests
- `BUILD_COMPLETE` → `RESOLVED` happens when the ticket's regression test passes on QA's nightly run **and** it has no Human check item open.
- A ticket with a Human check item stays open until Hitesh confirms it.

## T6. Safe test data
- QA only, QA personas (`e2e/helpers/roles.ts`). Never production (the freeze stands).
- Tests that write data clean up after themselves. Tests never change a persona's saved state (city, profile, roles) without restoring it.
- No real payments, no real emails/SMS to real people, no passwords typed into a live browser by chat.

## T7. Every handoff reports testing
Tests added (file and name, one line each on what they cover); before/after results for each regression test; CI run link and result on the pushed head; any quarantined test with its ticket; the Human check list.

## T8. A spec owns its data (Hitesh, 20 Dec 2026)
A spec owns its data: mock with `page.route` or create and delete its own fixtures. A precondition on shared QA data goes through the orchestrator registry (`e2e/helpers/orchestrator.ts`) as a `block` check, never as a bare `expect` in a spec. A block check only reads; it stops the run in global setup with one message (check, offending rows, specs, fix). Known dependences: `docs/e2e-data-dependence.md`.

## Transition (until the suite is repaired)
The e2e suite is broken today (1 green run ever, every run since mid-Sep cancelled, nightly never scheduled). **Repairing it is the next dispatch.** Until it lands, chat merges on unit CI + CC's committed specs and their reported results, and T2's e2e gate is waived **only** for that reason. From the repair dispatch onward, T1-T7 apply in full.
