# CC dispatch: performers can't be a +1 on their own show (BUG-2612-017, part 2)

> Branch **`fix/journey-editor`** (PR #826). Runs **after** `cc-prompt-one-plus-one.md`: fetch the branch first and build on what that run pushed. If part 1 isn't there, stop and say so. 25-min limit. Small edits, commit + push after each; every commit except the last ends with `[wip]`. **Commit nothing named cc-autopilot-status.md. Don't edit `.github/workflows/*` or `e2e/impact-map.json`.** Follow `docs/testing-rules.md`. Run only the specs you touch. No DB migration; don't change existing QA rows outside your own fixtures.

Hitesh's decision (15 Dec): **an artist performing in a show can't be another performer's +1 in that show.** The +1 is meant to bring a new audience member.

- **Rule:** in `confirmPlusOne`, inside the same lock/transaction as part 1, refuse with 409 when the user is the artist of any live `Performance` on the same event. "Live" = on the lineup as the public event page shows it; use the existing status rule for that, don't invent one. Cancelled, rejected, withdrawn or only-applied slots don't block. This replaces part 1's narrower "own +1" check if it fully covers it. No ticket or booking is created when refused.
- Message: "You're performing in this show, so you can't be a +1." They can still buy a ticket and support artists in other shows.
- **UI:** a performer on the lineup sees no "I'll be there" button on any row of that event; show the supporters count the way signed-in users already see it, with no extra text per row. Return what the UI needs from `getPlusOneStatus` (own data only).
- Existing pledges by performers stay readable and must not crash. If someone who is already a +1 later joins the lineup, change nothing automatically; just report how the app behaves today.
- New copy only if needed, in all 12 locales, one dictionary per edit and commit.

Tests: unit (performer refused, cancelled performance allowed, other event allowed) and e2e at 390 and 1440 with own, cleaned-up fixtures (no button for a performer; direct POST -> 409, no booking, no PlusOne). Fails on `origin/qa`. If an existing spec uses a lineup artist as a supporter, change it only for this rule and justify it. tsc, eslint, token checker, unit green. Extend the `docs/design.md` entry.

Status file: cause, fix, tests before/after, the status rule used, the "joins the lineup later" behaviour, Human check list.
