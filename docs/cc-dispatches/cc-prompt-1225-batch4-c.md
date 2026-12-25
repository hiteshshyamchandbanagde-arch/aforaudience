# CC dispatch: batch 4 part C - the organiser changes the show

## Common rules (top of every part)
> Continue on the EXISTING branch **`batch/1227`** (if missing, stop and report). No rebase, no force-push. **90-min limit.** One item at a time, commit and push after each (`[wip]` on all but the LAST commit). No PR, no merge, no edits under .github/workflows/. docs/testing-rules.md applies: each test fails on origin/qa and passes on the branch. If an item proves bigger than described, finish the others and report it.
> Browser tests: only the specs named, one file at a time, retries 0, never the suite, only rows your spec made. QA has the Razorpay and UPI flags ON: mock a flag whenever a test depends on it. New pictures use `expectIsolatedShot`. New strings in all 12 dictionaries, one file per edit. India time everywhere, one `now` per request.
> Before the last commit: `prisma generate`, tsc, ALL self-tests, design-token checker and ratchet. Status file, up to 50 lines: head; per item cause, change, before/after; tests per file and size; anything not run; every default chosen; Human check list. Never a personal name in texts or documents.

**Order:** as numbered

## Part C: the organiser changes the show
**Rule (agreed 24 and 25 Dec):** one rule for ticket holders and for all artists in the lineup; the same for online, UPI and cash.
- Date, time, venue or city changes: stay, or cancel with everything back, AforAudience fee included. Doing nothing keeps the booking.
- Cancel until 24 hours before the NEW start. If the change comes in the last 48 hours, until the show starts.
- A delay of up to and including **45 minutes** is not a change, counted from the start the person agreed to, so small steps add up. They still get a message.
- Once someone has booked, no earlier date and no earlier start time.
- Changes on the last day are allowed. A paid venue stays locked as today.

1. **Rule file `src/lib/venue-change-refund.ts`.** `SCHEDULE_MOVE_MIN_MS` is 30 minutes with `>=`: becomes 45 minutes with `>` (45:00 no offer, 45:01 offer). The late window becomes 48 hours: change made 48 hours or less before the new start means open until the start, else until 24 hours before. The venue-moved offer closes hard at 24 hours today: give it the same window, using the time the new venue was confirmed. "Keep" sets the agreed values as today.
2. **No earlier start.** Server check in `api/events/[id]` PATCH before any write, 409 with a code, once a CONFIRMED or unexpired PENDING ticket or an active lineup slot exists. Compared with the event's current start. The form says why: "People have already booked, so the show can't start earlier." A re-sent unchanged value is fine. The change of end time stays free.
3. **Artists in the lineup.** `Performance.agreedStartAt / agreedCity` set on every creation path (five, see part B) and back-filled with the OLD values in the transaction that saves the change. Same offer function as tickets. The card shows "Stay" and "Leave with full refund until {time}". Paid online: refund through `refundArtistPayment` with its own trigger and reason, full whatever the 7-day rule says. Cash or UPI: refund due from the organiser within 7 days, as in other cancels. The block on artist cancels inside 24 hours does not apply while the offer is open. A buy-in carried from an earlier row is refunded once, never twice. **Every artist in the lineup gets the message and the same choice, free, fee or buy-in (owner, 25 Dec evening: "all should get").** Free slot: "Stay" or "Leave", nothing to refund. Fee: "Stay" or "Leave"; if the organiser already paid the fee, the artist pays it back in full within 7 days (the one who received the money cancels = everything back). Leaving in this window never counts against the artist. A slot that becomes free goes to the waitlist as today, through the overlap gate of part B. Agreed start and city are stored for every lineup row, not only buy-ins; the migration is applied and the fields are in the schema.
4. **Messages and the organiser's confirm.** One popup with the number of tickets AND artists and the highest amount. One push per person and change. 45 minutes or less: "now starts at 7:30 pm", no offer.

The pages, FAQ and dictionaries that EXPLAIN the rule are the next run (texts). Here only the texts of the screens, popups and pushes you build.

Tests: boundaries (44, 45, 46 minutes; 20 + 20 + 20 minutes; 48:01 and 47:59 hours; 24 hours; midnight India time; UTC and New York machine time); refund once under a double tap; 409 with nothing written; e2e `ticket-schedule-change-refund`, `ticket-venue-change-refund`, `event-edit-venue-lock`, `event-edit-venue-move-confirm`, both sizes.
