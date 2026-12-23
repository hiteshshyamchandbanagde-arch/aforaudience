# CC dispatch: 23 Dec evening, B2 - artist side: event-cancel cascade, refund rules shown correctly, approval push

> Create branch **`fix/artist-cancel-1223`** off current `origin/qa`. Small commits, push after each, last one without `[wip]`. **70-min limit.** No workflow edits, no QA data changes, no CI e2e runs, no skip/only, no migration. Locales last (all 12, one file per edit). Every fix leaves a permanent test. Another branch (`fix/venue-safety-1223`) is changing venue booking code at the same time: do not touch `DirectPayBookings.tsx`, `venue-online-pay*` or `venue-bookings/*` here. If time runs out: A, then B, then C.

## A - event cancelled by the organiser must reach artists (P0)
`events/[id]/cancel` rejects applications but leaves Performance rows active. On QA a cancelled event still shows artists "CONFIRMED" + Cancel slot, or "Awaiting payment" + **Pay buy-in online** (an artist could pay for a cancelled show).
1. In the same transaction cancel the event's active performances (`cancelledAt`, `cancelledBy: ORGANISER`, `directPayStatus: CANCELLED` where set).
2. Server: refuse creating an artist payment order for a cancelled event or cancelled performance (409). A payment captured after cancel is refunded in full (existing path).
3. Artist UI: such slots show "Event cancelled" + refund state; no Pay / I've paid / Cancel slot; not in Upcoming Performances (also hides older rows whose event is CANCELLED but whose performance was never updated).
4. Application label "Cancelled - event cancelled", not REJECTED (derive from event status, no enum change).
5. The cancel-event popup lists artist buy-in refunds (count + total) next to tickets and venue.
6. Check: an artist who already withdrew under 7 days before the show (no refund by rule) must NOT be refunded later when the event is cancelled. `artistPaid` selects every row with `onlineRefundStatus: null`; add a test.

## B - the refund rule shown must be the rule applied (must fix before launch)
Decided rule for ONLINE artist buy-ins: artist withdraws 7 or more days before the show = full refund; under 7 days = no refund. The money already follows this. The text does not: payment card, popup, cancelled card badge ("REFUND AS AGREED"), stored `directRefundStatus: AS_AGREED` and both pushes use the cash/UPI 15-day term.
For online payments show the exact outcome for THIS show from the same function that decides the refund:
- before paying, next to the Pay button, and on the paid card beside Cancel slot: "Withdraw by <date> for a full refund. No refund after that." or "No refund if you withdraw: the show is less than 7 days away."
- popup: "₹X will be refunded in full." or "Your ₹X will not be refunded."
- cancelled card: "No refund: withdrew less than 7 days before the show" (no refund-due badge, no "refund received" button). Do not store AS_AGREED for online payments.
- organiser push names the artist, one title for both cases, and says whether ₹X goes back from her Razorpay account or stays with her.
The 15-day wording stays for cash/UPI only. When online payment is available, drop "Cash only", "Pay in person" and "AFA doesn't collect this money" from the card and put cash/UPI under "Other ways to pay".
Both cancel buttons (payment card + Upcoming Performances) use the same popup and the same rule. After cancelling, the card updates without a manual reload.

## C - approval and withdrawal states
1. Approval push with a buy-in due: "You're approved for <event>. Pay ₹X by <date, time> to confirm your spot." It opens the artist payment card (anchor on the artist Overview), not Find gigs. "You're in the lineup!" only once nothing is due.
2. Find gigs card: approved but unpaid = "Approved. Pay ₹X by <date>" + button to the payment card, no Share Poster yet. After withdrawal = "You withdrew on <date>" and Apply again works.
3. Find gigs: when the home city has no events, show all cities with a note instead of an empty page.
4. Organiser's application card: "Approved, waiting for ₹X (due <date>)" / "Confirmed, ₹X paid" / "Withdrew".

## Finish
Status file: head; files; tests with before/after; what is left; Human check list for QA phones.
