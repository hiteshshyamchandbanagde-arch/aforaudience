# CC dispatch: 23 Dec evening, FIX-5 - one screenshot test that depends on other data on the page

> Branch **`fix/e2e-isolated-shot-1223`** off current `origin/qa`. **20-min limit, small.** Test files only: no app code, no migration, no workflow edits. The LAST commit has no `[wip]`.

`e2e/application-closed.spec.ts:106` at 390 has now flipped twice between the same two images: 474 px different before the baseline was re-recorded (run 51347216806) and exactly 474 px different after it (job 158744506619, PR #862, which does not touch that card). So `snapToWholePixel` is not enough: the text antialiasing still depends on what sits above the card, i.e. on QA data (today's phone tests added applications for Hrithik).

1. Confirm it from the images of both runs: identical content, only text-edge antialiasing. If there is a real difference, stop and report.
2. Make the shot independent of the page: before the screenshot, put a deep clone of the element (computed width kept, same theme and fonts) alone in a fixed, opaque layer at a whole-pixel position (0,0 offset, e.g. top/left 0) with the page's own background, no transform or translate on it, and shoot the clone. Shared helper in `e2e/helpers/`, used by the specs that use `snapToWholePixel` today (application-closed, ticket-actions, unfinished-checkout). Remove `snapToWholePixel` if nothing uses it.
   All non-visual assertions stay on the real element.
3. Prove it: run each spec against the QA deployment at 390 and 1440 with 0, 1 and 2 extra rows injected above the card (`page.route` or DOM, no QA data writes): the image must be byte-identical or 0 px different each time.
4. Re-record only the baselines of those shots, and say in the status file what each one shows compared to the old one. No threshold change, no skip.

Status file: head; what the images showed; the 0/1/2-row proof; baselines changed.
