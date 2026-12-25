# CC dispatch: admin Review spec, trailing slash (test file only)

> Continue on the EXISTING branch **`fix/admin-review-back`** (head `5ba6a3f1`, PR 873 open into qa). No rebase, no force-push. **25-min limit.** Only `e2e/admin-review-section.spec.ts` may change. No PR, no merge, no edits under .github/workflows/. One commit, no `[wip]`. If something in app code is wrong, do not change it: report it.

Short test 51713338740 on the branch preview: 90 passed, 8 failed, all in this spec (4 tests, both sizes), all the same cause: the app adds a trailing slash (`/dashboard/admin/feedback/#event-notes`, `href="/dashboard/admin/"`), the spec expects none.
1. Accept the slash in every URL and href check of the spec (`/\/dashboard\/admin\/feedback\/?#event-notes$/`, `/^\/dashboard\/admin\/?$/`). The rest of the address stays strict; `/dashboard/admin/feedback` must still fail the Back to Dashboard checks.
2. The steps AFTER those lines never ran (first waiting item visible below the header, landing on the overview). Run them now and report honestly: if one fails, it is a finding about the app, not something to loosen.

**Prove it:** the complete spec, both sizes, retries 0, **twice in a row** on the branch preview (link in the PR 873 comment; open, no bypass needed).
Status file (up to 15 lines): head; change; both runs; any finding.
