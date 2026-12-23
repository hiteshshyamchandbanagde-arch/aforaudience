# CC dispatch: 23 Dec evening, B4 - refund rules decided by the product owner

> Create branch **`fix/refund-rules-1223`** off current `origin/qa` (must contain `isVenueLost` from B1; if not, stop and report). **70-min limit.** Small commits, push after each, last one without `[wip]`. No workflow edits, no QA data changes, no CI e2e runs, no skip/only. Locally run only the specs you touch. Locales last (all 12, one file per edit). Every fix leaves a permanent test (docs/testing-rules.md).
> No migration. If time runs out: A, B, C, then D.

**Rule: if the TICKET HOLDER cancels, the platform fee is never refunded. In every other case (organiser, venue, or the system) the refund is full, including the fee.**

## A - buyer cancels
`src/lib/refund-policy.ts`: the 7-14 day tier refunds 50% of `totalAmount`, which includes half the fee. Change to 50% of (paid - booking fee), `feeWithheld: true` when there is a fee. 14+ days stays (paid - fee). Update the header comment (the assumption is now decided), the refund policy page, the cancel sheet and self-tests. Same numbers in the API, the preview and Razorpay refunds. A changed expectation in an existing test must be explained in the status file.
A ticket already checked in cannot be cancelled by the buyer: server 409 "This ticket has already been checked in.", no Cancel button.

## B - venue lost: the holder may leave with a full refund
While `isVenueLost` is true, or after the organiser moved a sold event to another venue or date: ticket card shows "Keep my ticket" / "Get a full refund (₹X)". The refund includes the fee, at any time before the show, reason `venue_changed`. This is not a "buyer cancels" case. For a moved event the offer lasts until 24 h before the show.

## C - auto-cancel 7 days before
In the existing cron: an event with `isVenueLost` true and its start less than 7 days away is cancelled through the SAME code as the organiser's Cancel event (extract a shared function, do not copy it): full refunds incl. fee, artists' buy-ins refunded, everyone told. Reason: "No venue was confirmed in time." Idempotent, small batch, one audit log line. If the venue is lost when the show is already less than 7 days away, give the organiser 48 h, but never past 24 h before the show. Remind the organiser 3 days and 1 day before the auto-cancel. Pure rule + self-tests for every boundary. It must never touch an event that never had a confirmed venue booking.

## D - refund status text
Until the refund is processed, buyer and artist cards say "Refund of ₹X in progress"; when it is waiting for balance, "Refund of ₹X pending, it will be sent as soon as the organiser's account can pay it"; "refunded" only when PROCESSED. A free cancelled ticket: "Free ticket cancelled, nothing to refund." An unpaid reserved ticket shows "Pay by <time>".
The low-balance message to an organiser or venue owner names the amount owed and says to add funds in Razorpay.

## Finish
Status file: head; files; tests with before/after; what is left; Human check list.
