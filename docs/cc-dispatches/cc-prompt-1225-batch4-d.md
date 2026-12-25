# CC dispatch: batch 4 part D - refund texts, one clock style

## Common rules (top of every part)
> Continue on the EXISTING branch **`batch/1227`** (if missing, stop and report). No rebase, no force-push. **90-min limit.** One item at a time, commit and push after each (`[wip]` on all but the LAST commit). No PR, no merge, no edits under .github/workflows/. docs/testing-rules.md applies: each test fails on origin/qa and passes on the branch. If an item proves bigger than described, finish the others and report it.
> Browser tests: only the specs named, one file at a time, retries 0, never the suite, only rows your spec made. QA has the Razorpay and UPI flags ON: mock a flag whenever a test depends on it. New pictures use `expectIsolatedShot`. New strings in all 12 dictionaries, one file per edit. India time everywhere, one `now` per request.
> Before the last commit: `prisma generate`, tsc, ALL self-tests, design-token checker and ratchet. Status file, up to 50 lines: head; per item cause, change, before/after; tests per file and size; anything not run; every default chosen; Human check list. Never a personal name in texts or documents.

**Order:** as numbered. If time is short, stop after a finished step of item 3 and say what is left

1. **"In short" box on /refund-policy, new text (owner: ok, 25 Dec).** Short lines instead of one block: "**You cancel 7 days or more before the show:** you get your money back." / "**You cancel later:** no refund." / "**The other side cancels:** you get everything back." Under it, smaller: "Tickets: if you cancel, the AforAudience fee is not refunded." The line "This is a summary. The sections below are the full policy." stays.

2. **Texts, plain, "not for lawyers".** Refund policy section 2, FAQ (`src/lib/faq-content.ts` still says 30 minutes), terms, chat assistant, 12 dictionaries. Grep for "30 minutes" but leave the pay-at-the-door release alone, that one IS 30 minutes. Text for section 2:
   "**If the show is cancelled,** you get everything back, including the AforAudience fee. **If the date, venue or city changes, or the show starts more than 45 minutes later,** you choose: keep your booking, or cancel and get everything back. You can cancel until 24 hours before the new start. If the change comes in the last 48 hours, you can cancel until the show starts. If you do nothing, your booking stays. This is the same for artists in the lineup."

3. **One clock style: am/pm everywhere (owner, 25 Dec evening).** 24-hour times next to "8:30 pm" confuse people. Every time a person reads is am/pm, in India time. No setting to choose the clock. Stored values, APIs and calculations stay as they are ("21:00").
   - One shared formatter for "HH:MM" text and for instants, in `src/lib/format-date.ts` (its time style is already 12-hour). Format "9:00 pm", small letters, one space. Ranges "6:30 pm – 9:00 pm"; an end after midnight "9:00 pm – 12:30 am (next day)".
   - Replace every direct print of startTime / endTime. First count: 15 places in 10 files (EventCard, tickets, both posters, artist dashboard and events, tours, organiser edit, create and tour pages). Event page, emails, PDF, pushes, reminders, admin and door screens: search and list, that count does not cover them.
   - Input fields (`type="time"`) follow the phone's own setting and can't be forced: under the field show the chosen time in am/pm.
   - A self-test that fails when a page prints a raw time again. Boundaries: 00:00 = 12:00 am, 12:00 = 12:00 pm, 12:30, 23:59. Other languages: same am/pm unless a language already has its own words in the formatter.
   - Existing tests and pictures that contain a time: update them and list each one. Renew only pictures whose only change is the time.

Run live, both sizes: `legal-pages`, `pay-at-entry`, and the specs whose text you changed for item 3.
