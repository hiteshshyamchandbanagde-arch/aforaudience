# CC dispatch: 23 Dec evening, B6 - remaining small fixes from the phone test

> Create branch **`fix/phone-polish-1223`** off current `origin/qa`. **75-min limit.** Small commits, push after each, last one without `[wip]`. No workflow edits, no QA data changes, no CI e2e runs, no skip/only. Locally run only the specs you touch. Locales last (all 12, one file per edit). Every fix leaves a permanent test (docs/testing-rules.md).
> No migration. Work in this order and stop at the limit; list what is left.

1. Edit page, "Save & Publish" on a DRAFT whose venue is already confirmed says "Event saved" but stays DRAFT ("Publish Event" on the View page works). It must publish. "Save as Draft" on a draft must save, not show the "Unpublishing" error.
2. Event form: after the "seats over venue capacity" error, check whether another changed field (+1 per artist, 1 to 0) is lost on the next save. Reproduce first; if it does not reproduce, say so.
3. City names: store one English city name for a venue whatever language Google returns ("नई दिल्ली" -> "New Delhi"). Fix it where a venue is saved, plus one mapping used when filtering and displaying, so existing rows work without a data change.
4. Share posters: Devanagari is garbled ("नई दिल्ली" with letters in the wrong order; the font is loaded but the image renderer does not shape the script). Both organiser and artist posters. The ticket PDF renders it correctly. Add a test on the rendered output.
5. Cancelled event, organiser page: hide Edit, Share Poster and Choose another venue; show a refund summary. Draft event: hide Share Poster.
6. My Tickets: cancelled and refunded tickets go into their own "Cancelled" section, not Today/Upcoming. Venue requests: items needing action first, finished ones under "Past".
7. Fee is called "AforAudience fee" everywhere (checkout says "Booking fee"). "Seats booked so far" counts paid seats only.
8. Organiser pushes: one for every ticket sale, showing ticket sales without the AforAudience fee ("Ticket sales: ₹400"); the cancel push includes the refund amount.
9. Check-in opens on the day of the show (event time zone), server and UI; e2e fixtures may need their own today-dated event. "1 ticket", not "1 tickets".
10. Desktop dashboard: the left menu stays in place while the page scrolls (sticky under the header, own scroll when taller than the screen).
11. Ticket PDF: ₹ instead of INR. Push small icon: a transparent single-colour badge image (Android shows a white square now).

## Finish
Status file: head; files; tests with before/after; what is left; Human check list.
