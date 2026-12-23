# CC dispatch: 23 Dec night, B4 part 2 - auto-cancel without a venue + refund offer when date, time or city changes

> Work on the EXISTING branch **`fix/refund-rules-1223`** (parts A and B done and reviewed). Rebase on `origin/qa` first. **75-min limit.** Small commits, push after each, last one without `[wip]`. No workflow edits, no QA data changes, no CI e2e. Locales last (all 12, one file per edit). Money code: tests first. If time runs out: 1, then 2, push, list the rest.

## 1. Finish part C and D of `cc-prompt-eve-1223-b4-refund-rules.md`
Read them there and build exactly that. The pure rule `src/lib/venue-lost-auto-cancel.ts` and its tests exist. The cancel goes through the same event-cancel path as the organiser's (full refunds incl. fee, artists, guests), once only, reason "No venue was confirmed in time."; the push must not say that the organiser or a host cancelled.

## 2. New (Hitesh, 23 Dec): date, time or city changed -> full refund offer, fee included
Same offer as a venue change ("Keep my ticket" / "Get a full refund (₹X)", reason `venue_changed`'s sibling `schedule_changed`), extending `venue-change-refund.ts`; do not build a second mechanism.

Migration already applied on QA. Commit the identical file `prisma/migrations/20261223160000_booking_agreed_schedule/migration.sql`:
```sql
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "agreedStartAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "agreedCity" TEXT;
```
- `agreedStartAt` + `agreedCity` = what the holder agreed to. Set at booking. For an older booking (null), fill in the OLD values in the same transaction as the organiser's change, before it is saved.
- Offer open when the event's start moved by 30 minutes or more either way (date included), or its city changed, for a CONFIRMED ticket not checked in, until 24 h before the new start; if the change itself is made later than that, until the new start. A smaller time move: push only, no offer.
- "Keep my ticket" stores the new start and city as agreed, so the offer closes. Changing back to the agreed values also closes it.
- Paid online: refund through the existing refund path, once. Pay at the door or free: no money, one-tap "Can't make it" that frees the seats. Guests follow the booking and are told the true reason.
- One push per holder and guest: "{event} moved from 30 Jan, 6:00 PM to 31 Jan, 7:00 PM. Keep your ticket or get a full refund by {time}." Doing nothing keeps the ticket.
- Before saving, the organiser sees: "12 bookings will be offered a full refund (up to ₹X, from your Razorpay account)." and must confirm.
- Existing edit rules stay (a date change with an accepted venue etc.). Cancel sheet: show this offer instead of the normal tiers while it is open.
- FAQ and refund policy page: add the rule in plain words, all 12 locales.

Tests: pure boundaries (29 / 30 min, city only, changed back, kept, checked in, 24 h cut-off, late change, old booking with null), one refund only when tapped twice, spec at 390 and 1440. Failing before, passing after. tsc, all `scripts/*.test.ts`, token check and ratchet (BASE_REF=origin/qa).
Status file: head; before/after; every refund path touched; anything left.
