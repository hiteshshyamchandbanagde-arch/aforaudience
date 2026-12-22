# CC dispatch: 22 Dec — H3 FIX-1 (PR #849, GEN-2612-022): trailing-slash href + reminders

> Existing branch **`feat/h3-audience-upi-1222`** (head e85e01f; check out from origin; rebase on origin/qa — H2 and others may have merged — resolve unions; force-with-lease). Last commit no `[wip]`. **50-min limit. Commit nothing named cc-autopilot-status.md. No workflow edits. No new migration** (20261222100000 is applied on QA; if reminders need a column, CUT them and say so). **No QA data changes.**

1. `e2e/audience-upi-flag.spec.ts:62` (both projects): "Add UPI ID" link href expected `/dashboard/organiser/edit`, rendered `/dashboard/organiser/edit/` — `trailingSlash: true` makes Next `<Link>` render the slash (repo convention, see G5 FIX-1 on #844: specs match the rendered "/x/"). Update the spec string to `/dashboard/organiser/edit/`. One-line justification in the status file.
2. Reminders (left out of the first run): audience who held a seat but hasn't tapped "I've paid" → push at ~15 min left ("Pay ₹X to {organiser} within 15 minutes to keep your seats"); organiser with payments awaiting confirmation → push 1 h before the event start if any are still unconfirmed. Reuse the existing reminder/cron mechanism used for venue direct-pay (find it); no new schema. Self-tests for the "who gets reminded when" helpers.
Status file: head, files, tests.
