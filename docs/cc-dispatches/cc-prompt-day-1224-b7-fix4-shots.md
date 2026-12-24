# CC dispatch: 24 Dec, door build FIX-4 - the two desktop pictures of "Needs your action"

> Branch **`fix/phone-polish-1223`** (PR #863), on its current head. **20-min limit, small.** Test files only: no app code, no migration, no workflow edits. Commits end `[wip]` except the LAST one. Do not rebase, do not merge: chat does that.

Run 51409588604 (job 158850115156): `e2e/needs-action.spec.ts:49` and `:87` failed on chromium-desktop only, both only at `toHaveScreenshot` (`needs-action-list-1440.png`, `needs-action-empty-1440.png`), about 1% of pixels. Every other assertion passed.

1. **Look at the pictures first.** Artifact `playwright-test-results` (id 17698985241) of that run: expected, actual and diff for both. Write in the status file exactly what differs: size, position, text, colour.
   Suspected cause, NOT proven: the sticky sidebar in `src/components/DashboardShell.tsx` (`STICKY_SIDEBAR_STYLE`) changes the width or position of the content by a hair.
2. If text, layout or colour inside the panel really changed for the worse (clipped, overlapping, wrong width), **stop and report**. Do not re-record over a real bug.
3. If it is only the panel's width/position or text antialiasing: use `expectIsolatedShot` (`e2e/helpers/isolated-shot.ts`) for both shots, at 390 and 1440. All other assertions stay on the real element.
4. Prove it: 0, 1 and 2 extra rows above the panel (`AFA_SHOT_PROOF_ROWS`) give the same image each time.
5. Re-record only these baselines, and say what each new one shows compared with the old one. No threshold change, no skip.

Status file: head; what the pictures showed; the proof; baselines changed.
