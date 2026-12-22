# CC dispatch: 22 Dec — R2 ticket payments into the organiser's connected Razorpay account (OAuth) + ₹10 buyer fee — GEN-2612-014 part 2 — flag RAZORPAY_CONNECT

> **Normal rules.** Create branch **`feat/r2-razorpay-payments-1222`** off current `origin/qa` (R1 #851 merged: `OrganiserRazorpayConnection`, `getOrganiserRazorpayToken`, token-crypto, flag `RAZORPAY_CONNECT`). Small commits, last no `[wip]`, push after each. **90-min limit**; push a coherent finished part and say what's left. **Commit nothing named cc-autopilot-status.md. No workflow edits. No QA data changes. No CI e2e runs.** Locales last, one per commit, all 12. Self-tests + tsc + build green. T1. Design tokens only.
> **Schema:** avoid it if existing Booking/Payment fields cover it (Payment model + platform fee fields exist — reuse). If truly needed: ONE additive migration `20261222140000_razorpay_oauth_payments`, chat applies to QA; SQL in status file.
> **Flag:** whole new path only when `isFlagOn('RAZORPAY_CONNECT')` AND the event's organiser has a CONNECTED connection. Otherwise today's behaviour (incl. the old Route path behind paidBookingsEnabled) is untouched.

## Decided (Hitesh 22 Dec)
- **Buyer pays an AforAudience platform fee on top of the ticket price**: default **₹10 per booking (not per seat), inclusive of GST**, admin-configurable — use `PlatformSettings.audienceBookingFee` (paise; existing min/max ₹1–₹500). Do NOT use `ticketCommissionRate` for this path.
- Fee applies **only to online (Razorpay) payments**; Free / Pay at entry / UPI-direct bookings pay no fee.
- Refunds: organiser cancels the event (BUG-2612-054 flow) → buyer refunded in full incl. fee; buyer cancels → ticket refunded per the organiser's rules, **fee kept**.
- Razorpay's own MDR is borne by the organiser (their account) — show nothing extra to the buyer.
- AforAudience never holds the ticket money.

## Build
1. **Event setting:** organiser event create/edit gets payment mode **"Online payment (Razorpay)"** — selectable only when flag ON and the organiser is CONNECTED (else disabled with "Connect Razorpay in Payouts" link). Reuse the existing ONLINE mode value.
2. **Checkout price:** event page + booking sheet show "Ticket ₹200 × n + AforAudience fee ₹10 = ₹(200n+10)" before paying; pure `onlineCheckoutTotal(ticketPaise, seats, feePaise)` with self-tests.
3. **Order:** create the Razorpay order **on the organiser's account** using their OAuth access token (`Authorization: Bearer`, from `getOrganiserRazorpayToken`), amount = tickets + fee, notes {bookingId, eventId, feePaise}. **Platform-fee split:** implement behind a second flag `isFlagOn('RAZORPAY_PLATFORM_FEE_SPLIT')` (default OFF): when ON, add a `transfers` entry of feePaise to the Linked Account id in env `RAZORPAY_PLATFORM_FEE_LINKED_ACCOUNT` (per Razorpay "Control Flow of Funds"; Razorpay must enable the `platforms_marketplaces` tag first — requested 22 Dec). When OFF, the fee stays in the order amount and is **recorded** on the booking/payment as `platformFeeDue` (so it can be reconciled/invoiced later). Unit-test both branches with an injected client.
4. **Checkout:** Razorpay Checkout with the organiser's OAuth **public_token** as `key` (per Razorpay OAuth docs) and the order id; verify the payment signature server-side (reuse `verifyPaymentSignature` logic adapted for OAuth if needed). Booking CONFIRMED only after verified capture; seats held during checkout (reuse existing hold/expiry).
5. **Webhooks:** partner-level webhook endpoint `POST /api/razorpay/oauth/webhook` (verify signature with env `RAZORPAY_PARTNER_WEBHOOK_SECRET`; idempotent): `payment.captured`, `payment.failed`, `refund.processed`, `account.app.authorization_revoked` (→ connection REVOKED). Map events to bookings via `account_id` + notes.bookingId. Do NOT set the webhook in Razorpay — report the exact URL + events in the status file; chat/Hitesh set it.
6. **Refunds:** on organiser event-cancel and on buyer cancel (per the rules above), refund via the organiser's token (full amount vs ticket-only); record refund state; idempotent.
7. **Tickets/emails/pushes:** existing ticket issue + email after CONFIRMED; receipt shows the fee line.
Self-tests: totals, fee-split branch, refund amounts (organiser cancel vs buyer cancel), webhook mapping + signature, mode availability. Spec (flags OFF on previews): event page/booking unchanged; new mode absent.

## Finish
Status file: head; migration SQL (if any); files; tests; webhook URL + events for chat; **What this touches** (booking, payments, refunds, webhooks, event form); Human check (Hitesh on QA, test mode, after chat sets flags): Mausami connected → event with Online payment ₹200 → Atul books 2 seats → sees ₹410 → pays with Razorpay test card/UPI → ticket issued → booking shows fee ₹10 → Mausami cancels event → Atul refunded ₹410.
