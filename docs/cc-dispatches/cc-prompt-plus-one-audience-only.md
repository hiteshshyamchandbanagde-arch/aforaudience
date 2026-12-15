# CC dispatch: +1 rules 2 and 3 (BUG-2612-017)

> Branch **`fix/journey-editor`** (PR #826). Fetch it first and build on what `cc-prompt-one-plus-one.md` pushed; if that isn't there, stop and say so. 70-min limit. Small edits, commit + push after each; every commit except the last ends with `[wip]`. **Commit nothing named cc-autopilot-status.md. Don't edit `.github/workflows/*` or `e2e/impact-map.json`.** Follow `docs/testing-rules.md` and AGENTS.md. Run only the specs you touch. Don't change existing QA rows outside your own fixtures. If time runs out, finish rule 2 cleanly and report the rest.

## Rule 2 (always)
Do everything in **`docs/cc-dispatches/cc-prompt-performer-not-plus-one.md`** (its branch/limit header is replaced by the one above). Finish and push it first.

## Rule 3 (organiser's switch, Hitesh 15 Dec)
The organiser can decide per event: **"Artists can't be a +1 (audience only)"**. OFF by default. When ON, nobody with an artist profile can be a +1 for that event.

- **DB:** chat already applied this on QA. Add the field to `prisma/schema.prisma` next to `plusOnesRequired` (`plusOneAudienceOnly Boolean @default(false)`) and commit this exact SQL as `prisma/migrations/20261215100000_event_plus_one_audience_only/migration.sql`. Don't run any migration:

```sql
-- BUG-2612-017 (Hitesh, 15 Dec 2026): organiser switch per event. When true,
-- nobody with an Artist profile can be a +1 for that event (audience only).
-- Additive, default OFF.
ALTER TABLE "Event" ADD COLUMN "plusOneAudienceOnly" BOOLEAN NOT NULL DEFAULT false;
```

- **Server:** in `confirmPlusOne`, same lock/transaction: when ON and the user has an `Artist` row, refuse with 409: "The organiser wants audience members as +1s for this show, so artists can't be one." No ticket or booking is created. Use the Artist row, not the account's current role. Create/update event APIs accept a boolean only and keep the current permission checks.
- **Organiser create + edit event forms:** a switch or checkbox directly under "Require a +1 per artist", shown only when that number is above 0, using existing form controls. Hint: "Artists can still buy tickets." Setting the number back to 0 hides it and it has no effect. Any "duplicate event" or draft flow must carry the value like `plusOnesRequired`.
- **Turning it ON later** never removes existing pledges; it applies to new ones only. Say so in the edit form's hint.
- **Event page:** an artist sees no "I'll be there" button; one quiet line for the whole lineup section gives the reason, not one per row. Audience users see no change.
- Copy in all 12 locales, **one dictionary per edit and commit**.

## Tests
Unit: ON + artist refused, ON + audience allowed, OFF + artist not on the lineup allowed, OFF + performer still refused (rule 2). e2e at 390 and 1440 with own, cleaned-up fixtures: organiser turns it on in create and in edit and it persists; artist sees the line and no button, direct POST -> 409 with no booking and no PlusOne; audience can still confirm. New tests fail on `origin/qa`. tsc, eslint, token checker, migration-replay and unit tests green. One `docs/design.md` entry for the three +1 rules.

## Status file
Per rule: what changed, tests before/after, existing tests changed and why, anything not done, Human check list.
