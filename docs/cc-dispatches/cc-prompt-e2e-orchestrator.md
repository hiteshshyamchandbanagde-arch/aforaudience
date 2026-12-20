# CC dispatch: e2e orchestrator — stop failures caused by shared QA data (20 Dec)

> **New branch `test/e2e-orchestrator` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit; if not done, push a finished part and list what is left in the status file. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Do not change QA DB data that e2e did not create (Hitesh is mid manual QA). **No e2e runs** (Hitesh 20 Dec: "ask me before e2e run") — run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. Read `docs/testing-rules.md` first; nothing here may loosen a test, skip one or raise a timeout.

## Why (Hitesh 20 Dec: "add more conditions to the automatic test so failures can be avoided; you can add an orchestrator")
PR #835's full run (50605373150) had 8 failures; 6 of them had nothing to do with the PR — they came from data Hitesh created by hand on QA during manual testing:
1. `e2e/zero-events-copy.spec.ts` (BUG-2610-020, guest + artist, both projects): `beforeEach` asserts `/api/events?city=Mumbai` is empty. Two real QA events ("Radhe Open Mic 27 dec 2026", "Radhe Open Mic Jan") now sit at Bandra Basement Stage, Mumbai → "QA has no events in Mumbai" fails before anything is checked.
2. `e2e/venue-past-requests-icons.spec.ts` (BUG-2610-025, both projects): the mocked past booking is "built from his [Vinayak's] real one", so Vinayak's new real bookings changed the row → screenshot 1254 px (2%) different.
The run then took 66 min to tell us this. The goal: a test fails only because the product is wrong, and when shared data is the problem the run says so in one line, at the start.

## Build (one commit each)
1. **Orchestrator** `e2e/helpers/orchestrator.ts`, called from `e2e/global-setup.ts` (fold the existing launch-waves / paid-bookings pre-flights, upcoming-fixtures and persona-cities steps into it, behaviour unchanged). A registry of checks: `{ id, specs: string[], kind: 'heal' | 'block', run(ctx) }`.
   - `heal`: repairs **only data e2e owns** (fixtures, personas' saved city/locale, fixture dates) — as today — and logs a `::warning::` naming what it fixed.
   - `block`: shared-data conditions it must not touch. If one fails, global setup throws **one** message: which check, the offending rows (id + name + owner, max 5), which specs depend on it, and the fix ("remove/move these, or change the spec"). Run stops in ~1 min instead of 60.
   - Writes `test-results/orchestrator.json` (checks, results, durations) and prints one summary line.
   - Pure decision logic in a separate module with self-tests `scripts/e2e-orchestrator.test.ts` (fails on origin/qa: module absent): heal vs block, message format, row cap, specs listed.
2. **Make the two specs own their data** (preferred over blocking):
   - `zero-events-copy.spec.ts`: stop depending on Mumbai being empty. Use a city that only e2e controls (e.g. `page.route` for `/api/events?city=…` + `/api/venues/cities` returning an e2e-only city, or a dedicated e2e fixture venue in its own city created/cleaned by the spec). Same assertions as before, keep the 390 + 1440 coverage. Justify in the status file.
   - `venue-past-requests-icons.spec.ts`: build the mocked past booking from a **fixed synthetic object** (fixed names, dates, ₹37,417), not from Vinayak's real one, so the screenshot only changes when the UI changes. Baseline: update it only if the new fixed data changes the pixels, and say so in the status file (chat reviews it).
3. **Data-independence audit** (no fixing beyond the two above): grep `e2e/*.spec.ts` for preconditions on shared QA data that humans can change (counts/emptiness of real events, venues, bookings by city or persona; "built from real" mocks). List them in `docs/e2e-data-dependence.md` with spec:line, what they assume, and the suggested change; register each as a `block` check in the orchestrator so a conflict fails fast with a clear message.
4. **Failure classes in the summary**: extend `e2e/ci-summary.mjs` (+ its self-test `scripts/ci-summary.test.mjs`) so the pass/fail annotation groups failures as PRECONDITION (orchestrator/`beforeEach` expectation messages), PRODUCT (assertion), INFRA (navigation/timeout/5xx), FLAKY (passed on retry). One extra annotation line, existing lines unchanged.
5. **Rule**: add T8 to `docs/testing-rules.md` (and one line in `docs/design.md` §9.0): "A spec owns its data: mock with `page.route` or create and delete its own fixtures. A precondition on shared QA data goes through the orchestrator registry as a `block` check, never as a bare `expect` in a spec."

## Finish
Open nothing (chat opens the PR as **draft** — no e2e until Hitesh says). Status file: pushed head, self-test before/after, list from the audit, every changed test line justified, any baseline change. **Human check (Hitesh):** none for UI; chat reviews the changed specs.
