# CC dispatch: 23 Dec evening, B7 FIX-1 - pay at the door: whoever enters first pays for the whole booking

> Work on the EXISTING branch **`fix/phone-polish-1223`** (B6 + B7). Rebase on `origin/qa` if it moved. **60-min limit.** Small commits, last one without `[wip]`. No workflow edits, no CI e2e. Locales last (all 12, one file per edit).

**Decision (Hitesh, 23 Dec, replaces B7 item 2's default):** for a pay-at-entry booking, the FIRST person to enter, buyer or guest, pays for ALL seats. Reason: a guest must not get in unpaid while the buyer never turns up.

Migration already applied on QA. Commit the identical file `prisma/migrations/20261223140000_booking_entry_paid/migration.sql`:
```sql
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "entryPaidAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "entryPaidByUserId" TEXT;
```
and the schema fields `entryPaidAt DateTime?`, `entryPaidByUserId String?` (the door staff user who took the money).

## Rule (one pure function + server, under the existing booking row lock)
1. Applies only when `paymentMethod = AT_ENTRY` and `totalAmount > 0`. Free and online bookings: no change.
2. Scan of a buyer QR or guest QR, ref entry, or the banner's / attendee list's Check in button, while `entryPaidAt` is null: **nobody is checked in yet.** The server answers `PAYMENT_DUE` with the full amount, seats and name. The screen says "Collect ₹1,000 for all 2 seats" with two buttons: "Paid, let in" and "Not paid" (closes, changes nothing).
3. "Paid, let in" sends the same code again with `entryPaid: true`: in one transaction set `entryPaidAt` + `entryPaidByUserId`, and check that person in by the normal seat rule. Two phones at once: paid is recorded once, seats never exceeded.
4. Everyone after that on the booking is let in normally, with the line "Already paid ₹1,000 at 20:49".
5. All the existing refusals (cancelled, wrong event, already in, full, not the show day) come BEFORE the payment step: never ask for money from someone who will be refused.
6. Old bookings already checked in before this change count as paid (no prompt for their guests).
7. **Sales:** `sales-split` counts an AT_ENTRY booking as Collected when `entryPaidAt` is set (or, for old rows, when ATTENDED as today). So a guest who enters first and pays moves the full amount to Collected, once. The no-show marker must not turn a paid booking into a no-show amount.
8. A booking with `entryPaidAt` set, or with any guest checked in, cannot be cancelled by the buyer online ("Already used at the door").
9. Tell people before they arrive: guest card, guest PDF and the accept question for such a booking say "₹1,000 for 2 seats is due at the door. Whoever enters first pays for everyone." The buyer's ticket keeps its amount and gets the same sentence.

Tests: pure tests for buyer first, guest first, re-scan, refused before payment, two at once, old rows, sales totals, cancel block; one door spec at 390 and 1440 (due, Paid let in, second person). Failing before, passing after. tsc, all `scripts/*.test.ts`, token check and ratchet.
Status file: head; before/after; anything left.
