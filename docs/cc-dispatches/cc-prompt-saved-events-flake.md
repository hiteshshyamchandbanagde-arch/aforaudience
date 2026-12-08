# CC dispatch: GEN-2609-007 saved-events e2e fails twice (Rule 4)

> **New branch `fix/saved-events-flake` off `origin/qa`.** No PR (chat opens it as draft). Small chunks, commit + push after each; every commit except the last ends its subject with `[wip]`. 45-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`: no loosening, no raised timeouts, no skip/only.

## Failure (twice → Rule 4: real bug or flaky; fix it, or quarantine with `test.fixme` + Feedback ticket in the same PR)
`e2e/saved-events.spec.ts:35` [GEN-2609-007] **mobile-chrome only**, "save an event with the heart, see it on /saved, unsave it there":
`TimeoutError: locator.click: Timeout 15000ms` waiting for `getByRole('link', { name: /Jaipur Mic Gala 100/i }).filter({ visible: true }).first().getByRole('button', { name: 'Save ev…' })`.
- Run 47844836669 (#796 full, 7 Dec 20:11 IST) and nightly run 47864023948 (qa `ff3b220`, 7 Dec ~22:50 IST). Passed in nightly 47795426026 (morning) and #801's full run, and in #796's Tier 1 smoke 47872104399 (23/0).
- Event `qa-jaipur-event-0001` "Jaipur Mic Gala 100", APPROVED, date 2027-02-06, unchanged since 2 Oct.

## Find the cause
Likely candidates: the card isn't in the first page/viewport of the list on 390 px (list order or count changed as other tests/fixtures add events), city filter (Jaipur vs the persona's city), the heart button's accessible name differs at 390, or the card is rendered twice (desktop + mobile) and `.first()` picks a hidden one before `filter({visible})`. Reproduce with only this spec, mobile-chrome, against `https://qa.aforaudience.com` or a local build.

## Fix
Prefer a deterministic fix in the spec (navigate to the event via search / its own page or a stable `data-` hook; wait for the list to load) or in app code if it's a real bug. If you can't make it reliable in this run, quarantine with `test.fixme` + a Feedback BUG ticket (displayId from `CodeCounter`) in the same branch, and say so.

## Finish
Run the spec 3× on mobile-chrome and 1× on chromium-desktop; all green. Status file: pushed head, cause, fix, before/after. **Human check:** none (test-only) unless app code changed.
