# CC dispatch: 23 Dec — venue double-booking gaps found on QA phone test (accept + pay online allowed on an already-confirmed slot)

> Create branch **`fix/venue-overlap-1223`** off current `origin/qa`. Small commits, last no `[wip]`. **60-min limit.** No workflow edits, no QA data changes, no CI e2e runs, no skip/only. Locales last (all 12). Every fix leaves a permanent test.

## What happened (QA, 23 Dec 10:38 IST)
Venue "Open Mic - Mix - Farewell to 2026" (owner Poonam) already had a CONFIRMED booking on **30 Jan 2027 18:00–21:15** (Mausami ki Masti, paid online ₹7,000). Mausami requested the same venue for another event on **30 Jan 18:00–01:30**. Poonam was allowed to **Confirm** it; Mausami saw **Pay online ₹15,000** and paid (pay_UFMppardHjyfC4). `applyVenueCapture` then hit the overlap check (`conflicting`) and **auto-refunded ₹15,000** (rfnd_UFMq0oGqs05s4d, reason captured_after_cancel) — correct money safety, but:
1. The owner could **accept** a request that overlaps an existing CONFIRMED booking (time overlap, incl. past-midnight end). Block it at accept (and at request time show "This slot is already booked" to the organiser), same overlap rule as `applyVenueCapture` but using actual start/end datetimes, not just dates.
2. **Pay online / I've paid** must not be offered when the slot is no longer free (re-check server-side in pay-online order creation → 409 with a clear message; hide the button in the list API).
3. Push said only "Venue refund started" — give the reason: "The slot was already booked, so your ₹X payment is being refunded in full." Booking card must show "Refund of ₹X in progress — slot already booked" (not "Accepted – awaiting payment").
4. Conflict refund reason should be its own value `slot_conflict` (not `captured_after_cancel`) in VenueBooking + artist equivalent, for clarity in logs/UI.
5. After checkout success the venue card does **not refresh** (toast "booking confirms in a moment" but the card still shows awaiting payment). Poll the booking (e.g. every 2 s up to 30 s) or refetch after the confirm call, and update the card to its real state (confirmed / refund in progress).

## Tests
Self-tests: overlap rule (same day, past-midnight, back-to-back = no overlap), accept blocked, pay-online blocked, refund reason/message choice. Spec (mocked): card updates after confirm without manual refresh.

## Finish
Status file: head; files; tests; Human check on QA.
