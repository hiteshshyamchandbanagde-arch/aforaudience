# CC dispatch: 23 Dec evening, B1 - venue safety (overlap + stop sales when the venue is lost)

> Create branch **`fix/venue-safety-1223`** off current `origin/qa`. Small commits, push after each, last one without `[wip]`. **70-min limit.** No workflow edits, no QA data changes, no CI e2e runs, no skip/only, no migration. Locales last (all 12, one file per edit). Every fix leaves a permanent test. If time runs out: finish and push Part A and Part B1-B3 first, and say in the status file what is left.

## Part A - overlap (never built: the 05:12 UTC run died before starting)
Do everything in `docs/cc-dispatches/cc-prompt-day-1223-venue-overlap.md` (items 1-5 and its tests), but on THIS branch. Also: a booking whose online payment was refunded for `slot_conflict` must not show "Awaiting payment", "I've paid", "Pay online" or the owner's "Confirm payment received".

## Part B - P0: an event keeps selling after its confirmed venue is cancelled
Found on QA: owner cancelled the CONFIRMED booking of "Mausami ki Masti" (`venue-bookings/[id]/direct-pay`, action `cancelConfirmed`). The event stayed APPROVED; the public page still shows the old venue and address and "Select tickets".

**B1. Pure rule** `isVenueLost(event, venueBookings)` + self-tests. True only when the event HAS had a venue booking that was CONFIRMED and is now CANCELLED, and has no CONFIRMED one now. Events that never had a venue booking (own venue, seeded events) keep selling. A new CONFIRMED booking makes it false again (sales reopen by themselves). Do not add an enum value or column.

**B2. Server blocks** while lost (409, clear message "Venue change in progress. Ticket sales are paused."): creating a ticket booking, creating a Razorpay order for an existing hold, pay-at-entry and UPI bookings, and artist applications. If a ticket payment is captured after the venue was lost, refund it in full incl. the AforAudience fee through the existing refund path (stays owed + hourly retry if it fails).

**B3. Public page + seats page + event cards**: no Select tickets button; show "Venue change in progress. Ticket sales are paused."; do not show the cancelled venue's name or address.

**B4. Organiser**: event page banner "The venue owner cancelled. N tickets are sold. Choose another venue or cancel the event." with the two existing actions (Choose another venue / Cancel event). Push names the EVENT, the date, the tickets sold, and opens that event page.

**B5. Ticket holders and confirmed artists**: one push "Venue change for <event>. The organiser is finding a new venue. Your ticket stays valid; we'll tell you the new venue or refund you if the show is cancelled." Ticket card: "Venue change in progress" instead of the old address.

NOT in scope (waiting for a product decision): automatic cancel of the event, and a self-service refund for ticket holders who don't want to wait.

## Part C - owner cancel wording for ONLINE-paid bookings
In the cancel popup, card and push, when `isPaidOnline(booking)`: "₹X will be refunded to <organiser> from your Razorpay account." Never "AforAudience does not hold this money" / "refunds directly" / the 15-day term for online payments (risk: owner pays twice). Mention tickets sold if any. Organiser card after an owner cancel must say "The venue owner cancelled this confirmed booking", not "declined the request". Owner and organiser booking cards show the EVENT title first.

## Finish
Status file: head; files; tests with before/after; what is left; Human check list for QA phones.
