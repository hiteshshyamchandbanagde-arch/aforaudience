# CC dispatch: 23 Dec evening, B8 - a buy-in already paid counts when the artist comes back to the same show

> Create branch **`feat/buyin-carry-1223`** off `origin/qa` if PR #862 (B5) is merged there, otherwise off `origin/feat/needs-action-1223` (B5 changed the approval route and the artist card). **75-min limit.** Small commits, push after each, last one without `[wip]`. No workflow edits, no QA data changes, no CI e2e. Locales last (all 12, one file per edit). Money code: small steps, tests first.

**Found on phones, 23 Dec:** an artist paid ₹99 online, withdrew 4 days before (no refund by the 7-day rule), applied again, was approved and had to pay ₹99 again. The organiser kept ₹198 for one ₹99 slot.

**Decision (Hitesh, 23 Dec):** the first payment counts, **but only if a slot is available, and only once the organiser approves.**

Migration already applied on QA. Commit the identical file `prisma/migrations/20261223150000_performance_buyin_carried/migration.sql`:
```sql
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "buyInCarriedFromId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Performance_buyInCarriedFromId_key" ON "Performance"("buyInCarriedFromId");
```
and schema `buyInCarriedFromId String? @unique` = the cancelled Performance row whose payment this row uses. Unique, so a payment is used once. A third return points at the second row, and so on (a chain; the money sits on the first paid row).

## Rule (pure function + server)
1. **Credit** = the online buy-in paid on this artist's latest cancelled Performance for the SAME event, only if cancelled by the artist, not refunded, no refund owed, pending or failed, and not already carried. Online payments only (cash/UPI records do not count).
2. **Slot first:** normal capacity rule, unchanged. A full show offers only the waitlist; a credit never reserves a place or jumps the queue.
3. **Then approval:** applying alone changes nothing. When the organiser approves, inside the same transaction that checks capacity: credit >= price -> the new row is CONFIRMED at once, no payment step, no 48 h expiry, `buyInCarriedFromId` set. Credit < price -> the artist pays only the difference online (same expiry). Credit > price -> confirmed, no money back.
4. Rejected or never approved: nothing changes, the credit stays for a later return to the same show. Never usable for another show.
5. **Refunds after a carry (the risky part):** organiser cancels the event or removes the artist -> refund the full money held for this artist and show: the original payment and any difference, each to its own Razorpay payment, once each. Artist withdraws again 7+ days before -> same full refund. Under 7 days -> no refund, credit remains. Today a no-refund withdrawal is never refunded on a later event cancel: that stays true when there was no carry.
6. The late webhook, retry and owed-refund paths must work with a carried row, and no path may refund a payment twice. Two approvals at once: one credit use.
7. **Text.** Artist: before applying again "You already paid ₹99 for this show. If you're approved, it counts and you won't pay again."; push after approval "You're in the lineup. Your ₹99 from 23 Dec counts."; card "Buy-in ₹99, paid 23 Dec". Organiser, on the application: "Already paid ₹99 on 23 Dec". Cancel popup states the real outcome.
8. Sales and totals count the money once.

## Also on the artist card
- Title "Performance fees · direct payment" -> "Performance fees".
- "Pay by 25 Dec, 9:03 PM" right beside the Pay button (today "Expires 25 Dec 2026" sits low under Other ways to pay).
- If the organiser has no UPI ID, do not ask for a UPI reference; offer cash only.
- Find Gigs: "Pay directly to the organiser - not yet processed or confirmed by the platform" is wrong when online is offered -> "Pay online once you're approved".

Tests: pure tests for every numbered rule, above all 3, 5 and 6; one spec at 390 and 1440. Failing before, passing after. tsc, all `scripts/*.test.ts`, token check and ratchet (BASE_REF=origin/qa).
Status file: head; before/after; every refund path you checked and what it does with a carried row; anything left.
