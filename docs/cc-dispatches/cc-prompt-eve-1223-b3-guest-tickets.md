# CC dispatch: 23 Dec evening, B3 - one person, one seat + guest tickets

> Create branch **`feat/guest-tickets-1223`** off current `origin/qa`. Small commits, push after each, last one without `[wip]`. **75-min limit.** No workflow edits, no QA data changes, no CI e2e runs, no skip/only. Locales last (all 12, one file per edit). Every fix leaves a permanent test. If time runs out: A, B, then C, and say what is left.

Migration: `CompanionTag.guestCode` (nullable, unique) is already applied on QA. Commit the identical file `prisma/migrations/20261223120000_companion_guest_code/migration.sql`:
```sql
ALTER TABLE "CompanionTag" ADD COLUMN IF NOT EXISTS "guestCode" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "CompanionTag_guestCode_key" ON "CompanionTag"("guestCode");
```
and the matching schema field `guestCode String? @unique`.

## A - one person holds one seat per event
Found on QA: Atul accepted Omkar's guest seat, then bought 3 seats and tagged Omkar back; Omkar accepted although he had his own ticket. "Has a seat" = own CONFIRMED booking, or ACCEPTED tag on a CONFIRMED booking, for the same event. One pure rule + self-tests, enforced on the server in all three places:
1. Tagging someone who has a seat: refused, "<name> is already going."
2. Accepting a tag when you have a seat: refused, "You already have a ticket for this show." The card offers Decline.
3. Buying while you are an accepted guest: confirm first, "<host> already has a seat for you. Buying your own ticket gives that seat back to <host>." On payment confirmed, release the guest seat and tell the host.

## B - guests follow the ticket
1. A tag may be chosen at checkout, but the guest is notified and sees the request only after the booking is CONFIRMED. An unpaid or expired booking never produces a request.
2. Booking cancelled or refunded (buyer cancels, organiser cancels the event): the guest's card goes away at once, the guest ticket stops working, and the guest gets a push "<host> cancelled your seat for <event>, <date>." Derive from booking status; no enum change. The buyer's cancelled card no longer says "Going with ... (confirmed)".
3. Accept popup: "Are you going to <event> with <host>?" for a future event; "Confirm you went" only after it.

## C - guest ticket (decided by the product owner)
**The buyer's ticket does not change** when a guest accepts: same QR, same ref, still "Admit N". The guest gets an extra guest ticket.
1. On accept (booking CONFIRMED) create `guestCode` (same alphabet/format family as ticketCode, clearly a guest code). Existing ACCEPTED tags get one lazily when first shown.
2. My Tickets, "You're going as a guest": QR, guest ref, "Guest of <host>", Download PDF (same PDF code, "GUEST TICKET - ADMIT 1", no price).
3. Check-in accepts both QRs. Total people let in per booking never exceeds the seats bought, whichever QR is used, safe against two scans at the same time. Each named guest enters once.
   - guest QR: "<guest>, guest of <host>. 1 of 2 in."
   - buyer QR after a guest is in: only the remaining seats can be checked in.
   - scanned again: "Already checked in at 18:05."
   - booking cancelled/refunded: both rejected, "Do not admit. This ticket was cancelled and refunded." White text on the red banner.
4. Hide the tagging box on 1-seat bookings and once every extra seat is tagged.

## Finish
Status file: head; files; tests with before/after; what is left; Human check list for QA phones.
