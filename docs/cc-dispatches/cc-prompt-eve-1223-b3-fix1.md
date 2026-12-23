# CC dispatch: 23 Dec evening, B3 FIX-1 - the buyer's scan must not use up a guest's seat

> Work on the EXISTING branch **`feat/guest-tickets-1223`**. Rebase on `origin/qa` first. **40-min limit.** Small commits, last one without `[wip]`. No workflow edits, no migration, no CI e2e runs. At most a few new strings, locales last (12, one file per edit).

**Bug.** `buyerDoorDecision` admits every remaining seat and `guestDoorDecision` refuses a guest once `bookingCheckedInAt` is set. Omkar (2 seats, Atul accepted) arrives first and scans: both seats are marked used, and Atul, arriving later with his own guest ticket, is refused. Guests arriving separately is the whole point of guest tickets.

**Rule.** A seat with an ACCEPTED guest belongs to that guest.
1. Buyer QR: checks in the buyer plus the seats without an accepted guest (seats - accepted guests). Accepted guests not yet in stay "expected".
2. The result lists the booking's accepted guests with their state ("Atul: not in yet" / "in at 18:05") and a "Check in" button each, so door staff can let in a group arriving together from one scan (reuse the existing companion check-in route, same lock).
3. Guest QR works before or after the buyer's scan, once.
4. Scanning the buyer QR again: "Already checked in at 18:05." plus the same guest list.
5. Total people in never exceeds the seats bought, under the row lock.
6. Once the buyer has checked in, no new tag can be added or accepted on that booking (its free seats have been used).
7. Counts ("N of M people checked in", attendee list, `checkin-counts`) count a checked-in buyer as 1 + free seats, and each guest separately.

Tests: pure rule self-tests for: buyer first then guest; guest first then buyer; together; 3 seats with 1 guest (buyer brings 1 unnamed person); re-scan of each; cancelled booking; tag or accept after the buyer is in. Show the "buyer first then guest" case failing before.

Also finish what the last run left: run `e2e/guest-tickets.spec.ts` and fix it if needed; check C4 (tagging box) at checkout. Run `node scripts/check-design-tokens.js` and `node scripts/design-token-ratchet.js` (BASE_REF=origin/qa), tsc and all self-tests.

Status file: head; tests before/after; what is left.
