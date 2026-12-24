# CC dispatch: door-release picture is not stable at 1440 (test files only)

> Continue on the EXISTING branch **`batch/1226`** (head `d1b7c83b`, PR 871 open into qa). No rebase, no force-push. **45-min limit.** Only files under `e2e/` may change. No PR, no merge, no edits under .github/workflows/. Commit and push; `[wip]` on all but the LAST commit. If the cause is in app code, do not change it: report it.

Short test 51667794060 on the branch preview: 296 passed, 1 failed, `e2e/door-release.spec.ts:34`, `chromium-desktop` only.
- Attempt 1: `door-release-bar-1440.png` 170 px different (line 73).
- Attempt 2: the bar MATCHED, then `door-release-late-1440.png` 1158 px different (line 87).
So the same content gives two different pictures from one run to the next. 390 is green.

1. **Find the cause with proof.** Take each of the two 1440 shots at least 6 times on the preview of this branch (fresh page each time), keep them apart from the baselines, compare pairs, look at the difference pictures and the elements' real values between runs (exact `getBoundingClientRect` width, button text position, focus / hover, font used, colours). Suspects: a fractional element width that varies, a hover or focus state (the mouse stays where it last clicked), a font that arrives late, a transition still running when the clone is made.
2. **Fix it at the cause** in the spec or in `e2e/helpers/isolated-shot.ts` (a helper fix must leave every other existing baseline green: name the specs that use it and run them). No looser threshold, no `maxDiffPixels`, no skip, no removed picture. Then make the new 1440 baselines from the preview, not from a local dev server.
3. **Prove it:** `door-release.spec.ts` 5 times in a row on the preview, both sizes, retries 0, all green.

If the preview is asleep or protected, use the same access the `e2e-preview` workflow uses (see `cc-prompt-1224-hotfix-check.md`).
Status file (up to 25 lines): head; cause with numbers; change; the 5 runs; specs re-run because of a helper change; anything not run.
