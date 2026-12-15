# CC dispatch: one person = +1 for one artist per show (BUG-2612-017)

> Branch **`fix/journey-editor`** (PR #826, exists, head 69c42de): add to it so one full e2e covers both. 40-min limit. Small edits, commit + push after each; every commit except the last ends with `[wip]`. **Commit nothing named cc-autopilot-status.md. Don't edit `.github/workflows/*` or `e2e/impact-map.json`.** Follow `docs/testing-rules.md`. Run only the specs you touch. No DB migration. Don't change or delete existing QA rows outside your own test fixtures.

Hitesh's decision (15 Dec): **a person can be the +1 of only one artist per event.** Seen on QA: one user is confirmed as +1 for two artists on the same show with one booking of one seat. Check the code first; if anything here is wrong, say so.

## Server (`src/lib/plus-one.ts`)
- `confirmPlusOne`: after the same-performance check, refuse with 409 when the user already has a `PlusOne` on **any other performance of the same event** whose booking still holds (use the existing `holdingBookingWhere` rule: a cancelled booking must not block them). Message names the artist: "You're already {artist}'s +1 for this show. One person can support one artist per show." Use the artist's public display name, never the username.
- Refuse when the user **is** that performance's artist ("You can't be your own +1.").
- Close the double-tap race: do the check and the `PlusOne` create under one per-user-per-event advisory lock in a transaction. Keep seat cap, occupancy, ticket and push behaviour as they are; no ticket or booking may be created when refused.
- `getPlusOneStatus`: also return what the UI needs, e.g. `supportingArtist: { performanceId, name } | null` for the signed-in user on this event. Only their own data.
- Existing double pledges stay readable and must not crash.

## UI (`src/app/(public)/events/[id]/EventDetailClientPage.tsx`)
- Once the user is someone's +1, the other artists' "I'll be there" button is replaced by a quiet line: "You're already {name}'s +1". Update all lineup rows right after confirming, without a reload. An artist doesn't see the button on their own row.
- `plusOneError` is one shared string rendered under every row: show it only on the row that was tapped.
- New copy in all 12 locales, **one dictionary per edit and commit**.

## Tests
Unit/self-test for the rule (same event refused, different event allowed, cancelled booking doesn't block, own performance refused). e2e at 390 and 1440 with own fixtures, cleaned up: confirm artist A -> B shows the line and no button; direct POST for B -> 409, no new booking, no new PlusOne. Must fail on `origin/qa`. Check `ga-occupancy`, `seat-rule` and other specs that pledge one user to two artists; change those only where they contradict this rule, and justify it. tsc, eslint, token checker, unit tests green. Short `docs/design.md` entry.

## Status file
Cause, fix, tests before/after, changed existing tests and why, anything not done, Human check list.
