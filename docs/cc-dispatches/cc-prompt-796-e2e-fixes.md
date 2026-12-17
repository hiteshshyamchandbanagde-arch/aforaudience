# CC dispatch: #796 partner screens — make its e2e green (Hitesh, 7 Dec: "what is important first, go accordingly")

> **Continue on `fix/partner-screens-clarity`** (`git fetch && git checkout fix/partner-screens-clarity && git reset --hard origin/fix/partner-screens-clarity && git merge --no-edit origin/qa`; push the merge first, subject ending `[wip]`). PR #796 is **draft** while you work (chat converted it; pushes to a draft run no e2e). Small chunks, commit + push after each; every commit except the last ends its subject with `[wip]` (AGENTS.md). 45-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`: no loosening, no skip/only, no raised thresholds; every test or baseline change is justified in the status file.

## Failures (full e2e run 47759577252 on `908ff1e`, 752 passed / 6 failed; `qa` nightly is green on these specs, so #796 caused them)
1. `e2e/waitlist-wallet-credit.spec.ts:80` — `e2e/helpers/events.ts` finds the gig card by `ancestor::div[contains(., "Buy-in required")]`; #796 changed the gig card pay labels, so the helper no longer matches. **Fix the helper** to the new label (or a stable `data-` hook on the card), not by loosening.
2. `e2e/organiser-check-approval.spec.ts:57` [BUG-2609-085] — the "Check approval status" button screenshot is 206×48 instead of 206×46 (#796 changed the action row in `src/app/dashboard/organiser/events/[id]/page.tsx`). Check the contrast assertion (>= 4.5:1) and "clear of the chat button" still pass. If the 2 px is an unintended layout change from #796 (padding/line-height), **fix the page** so the button is back to 46 px. Only if the new size is a deliberate part of #796, update the baseline and say why.
3. `e2e/launch-waves-states.spec.ts:159` [S1b-b2] — `[data-afa-wave-soon="W2"]` note "Artist slots with a fee open soon": 36↔37 px height at 390 and 1440. #796 added copy/notes on the organiser create/edit pages. Find what changed the note's height; fix if unintended, else update the baseline with the reason.
4. `e2e/launch-waves-polish.spec.ts:141` [S1b-c2] — `[data-afa-comp-option="FREE"]` parent: 100–142 px differ (`wave-w4-comp-options-390/1440.png`). Same approach as 3.

Download the run's `playwright-report` artifact if you need the diff images (`gh run download 47759577252 -n playwright-report`); if you can't, reason from the diff of `origin/qa...HEAD` on those pages.

## Verify (small chunks, Hitesh 11 Oct)
Run ONLY the 4 specs above against a local build or the branch preview, one at a time; regenerate a baseline only for a change you have justified (`--update-snapshots` scoped to that one spec + project). Unit tests touched by #796 (`scripts/artist-gig-card-copy.test.ts`, `scripts/organiser-event-actions.test.ts`, `scripts/plus-ones-field.test.ts`, `scripts/venue-page-rental-rate.test.ts`) pass; tsc; eslint on touched files.

## Finish
Status file: pushed head, per failure: cause → fix or baseline update + reason, before/after for each spec. **Human check (Hitesh, QA phone):** organiser event detail action row (Check approval status) and the create-event paid slot options look right; artist gig card pay labels.
