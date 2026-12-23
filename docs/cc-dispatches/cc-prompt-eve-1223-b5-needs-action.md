# CC dispatch: 23 Dec evening, B5 - "Needs your action" + how artists pay the buy-in

> Create branch **`feat/needs-action-1223`** off current `origin/qa`. **75-min limit.** Small commits, push after each, last one without `[wip]`. No workflow edits, no QA data changes, no CI e2e runs, no skip/only. Locally run only the specs you touch. Locales last (all 12, one file per edit). Every fix leaves a permanent test (docs/testing-rules.md).
> If time runs out: A first, then B.

Migration already applied on QA. Commit the identical file `prisma/migrations/20261223130000_event_artist_payment_mode/migration.sql`:
```sql
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "artistPaymentMode" TEXT;
```
and schema field `artistPaymentMode String?` (ONLINE | AT_VENUE | EITHER; null = older event, behaves as today).

## A - "Needs your action" at the top of Overview, every role
One API returning the signed-in user's items, built only from existing data, plus a count for the menu badge next to Overview. One line per item: what, which event, deadline, ONE button. Nearest deadline first. Gone once done. Second, quieter list "Waiting on others". Empty state: "You're all caught up."
- Organiser: artist applications to review; venue accepted, pay ₹X by; venue lost, choose another or cancel; refund waiting for balance, add ₹X.
- Artist: pay buy-in ₹X by. Waiting: application under review.
- Venue owner: requests to accept or decline; payment to confirm; refund waiting for balance.
- Audience: finish payment by; guest request to accept or decline.
- Admin: approvals waiting.
Never list an item from a cancelled or past event. A user with several roles sees all their items. Pure builder function + self-tests per item type; one spec at 390 and 1440. Keep queries small (counts and limited selects, no N+1).
Pushes for these items open the matching page.

## B - "How will artists pay the buy-in?"
Create and Edit Event, under Artist Payment Terms, only for Buy-in: Online (recommended; default when the organiser has Razorpay connected) / At the venue / Either. Without a connection, Online is disabled with a link to connect.
- ONLINE: artist sees only the online payment.
- AT_VENUE: no online button, server refuses an artist payment order; "Pay ₹X to the organiser at the venue."; the slot is confirmed on approval, no 48 h expiry.
- EITHER: both, cash/UPI under "Other ways to pay".
This never changes how the audience pays. Remove the Edit Event line promising a different amount per artist (Approve has no amount step).
Organiser's application card: artist photo, art form, rating if any, and a visible profile link.

## Finish
Status file: head; files; tests with before/after; what is left; Human check list.
