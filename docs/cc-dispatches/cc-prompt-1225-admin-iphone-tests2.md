# CC dispatch: admin Revenue "Back to Dashboard" test at desktop (test file only)

> Continue on the EXISTING branch **`fix/admin-review-back`** (head `57d57418`, PR 873 open into qa). No rebase, no force-push. **20-min limit.** Only `e2e/admin-review-section.spec.ts` may change. No PR, no merge. One commit, no `[wip]`.

Your finding is right and the proposal is approved: the link is `lg:hidden` on purpose, at desktop the sidebar is the way back. In the Revenue test:
- 390: as today (strict href, visible, click, lands on the overview).
- 1440: strict href stays, the link is NOT visible, and the sidebar's Overview link is visible, clicked, and lands on the overview. So both sizes prove a working way back.

**Prove it:** the complete spec, both sizes, retries 0, twice in a row on the branch preview.
Status file (up to 10 lines): head; change; both runs.
