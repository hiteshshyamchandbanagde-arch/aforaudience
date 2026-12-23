# CC dispatch: 23 Dec evening, B1 FIX-1 - late webhook must not cancel a valid ticket

> Work on the EXISTING branch **`fix/venue-safety-1223`** (PR #859). Rebase on `origin/qa` first. **15-min limit**, one small commit, no `[wip]`. No workflow edits, no locales, no e2e runs.

`refundCaptureIfVenueLost` (`src/lib/venue-lost-refund.server.ts`) also flips a booking that is already CONFIRMED. Razorpay retries webhooks: `payment.captured` for a ticket bought and confirmed BEFORE the venue was cancelled can arrive (again) after it, and would cancel and refund a valid ticket. B5's rule is "your ticket stays valid".

Fix: act only when the booking is still unconfirmed. A booking whose status is CONFIRMED returns false and is left alone (the webhook then behaves as before). An already CANCELLED/REFUNDED booking whose capture arrives after the venue was lost keeps being refunded once (existing claim). Make the status decision a guarded update, so a webhook and the confirm route racing each other refund once and never touch a ticket that just got confirmed.

Test: a pure decision helper with self-tests in `scripts/venue-lost.test.ts` for PENDING, CONFIRMED, CANCELLED, REFUNDED, each with venue lost and not lost. Show that the CONFIRMED case fails on the current branch head and passes after.

Status file: head; test before/after.
