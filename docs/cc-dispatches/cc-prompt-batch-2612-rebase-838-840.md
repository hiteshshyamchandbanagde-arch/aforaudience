# CC dispatch: rebase #838 and #840 onto qa after #839 merged (20 Dec)

> Two branches, one after the other. For each: `git fetch origin`, `git checkout <branch>`, `git rebase origin/qa` (own commits only; never merge), resolve conflicts, then `npx tsc --noEmit`, the branch's own self-tests, `npx tsx scripts/i18n-dictionaries.test.ts`, `node scripts/check-design-tokens.js`, then `git push --force-with-lease`. The final head of each branch must be a commit **without** `[wip]` (it is today; keep it last). 40-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** **No e2e runs.** No product changes beyond conflict resolution.

1. `fix/bug-2612-021-direct-pay-honesty` (PR #838). Known conflict: `src/app/dashboard/organiser/events/[id]/page.tsx` `EventDetail` — keep **both**: qa's `specialNotesStatus` / `specialNotesRejectionReason` fields **and** the branch's `directPayStatus` on `venueBooking`. Expect more in the same file (qa added the rejected-note banner, #839) and in dictionaries: keep both sides' keys.
2. `fix/bug-2612-020-event-limits` (PR #840). Known conflict: `e2e/impact-map.json` — keep both `e2e/note-reject-banner.spec.ts` and `e2e/event-limits-redirect.spec.ts` (valid JSON, comma). Dictionaries/edit page: keep both sides.

Status file: per branch, the conflicts and how each was resolved, new head, self-test results.
