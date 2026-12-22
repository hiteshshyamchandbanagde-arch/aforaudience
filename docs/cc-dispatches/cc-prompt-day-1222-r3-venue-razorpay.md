# CC dispatch: 22 Dec — R3 venue bookings "Pay online" into the venue owner's connected Razorpay (GEN-2612-024) — flag RAZORPAY_CONNECT

> **Normal rules.** Create branch **`feat/r3-venue-razorpay-1222`** off current `origin/qa` (R1 #851 + R2 #852 merged). Small commits, last no `[wip]`, push after each. **90-min limit**; push a coherent finished part. **Commit nothing named cc-autopilot-status.md. No workflow edits. No QA data changes. No CI e2e runs.** Locales last, one per commit, all 12. Self-tests + tsc + build green. T1. Design tokens; confirms via ConfirmActionDialog.
> **Schema:** generalise R1's connection to venue owners with ONE additive migration `20261222160000_razorpay_connect_owner_roles` only if needed (e.g. nullable `venueOwnerId` on `OrganiserRazorpayConnection` or a role-agnostic `userId`, unique per mode; keep RLS). Reuse `Payment` (R2 columns) for venue payments if it fits; else additive nullable columns on VenueBooking. Chat applies to QA; SQL in the status file.
> **Flag:** only when `isFlagOn('RAZORPAY_CONNECT')`; otherwise today's direct-pay flow is untouched.

## Decided (Hitesh 22 Dec)
- Venue owners can **Connect Razorpay** exactly like organisers (reuse R1: start/callback/refresh/disconnect, encrypted tokens). Put the card on the venue owner's dashboard (Payouts/Settings area).
- When a venue booking is **accepted** and the owner is CONNECTED, the organiser sees **"Pay online ₹X"** (Razorpay Checkout on the **owner's** account via the owner's OAuth token/public_token) **next to** the existing direct UPI/cash option. Owner not connected → only the existing direct flow.
- **No AforAudience fee** on venue payments. Razorpay MDR is the venue owner's (their account).
- On verified capture (signature + webhook `payment.captured` via the existing partner webhook, mapped by `account_id` + notes.venueBookingId): VenueBooking → paid + CONFIRMED automatically (same end state as owner "Confirm payment received"), event goes live per existing rules, pushes to both sides (name, venue, ₹ amount — GEN-2612-020 wording).
- **Refunds:** organiser cancels the event (BUG-2612-054 flow) → full refund of an online-paid venue booking from the owner's account (product rule: organiser cancels = full refund); venue owner cancels/declines after payment → full refund. Idempotent; webhook `refund.processed` updates state.
- The owner-set payment deadline (GEN-2612-023) still applies to online payment.
- Existing direct-pay statuses/badges/turn colours (GEN-2612-018) must treat "paid online" as confirmed/green.

## Tests
Self-tests: who-can-pay-online decision (flag × owner connection × booking state), amount (= stored snapshot total, BUG-2612-047), webhook mapping for venue bookings, refund decision table. Spec (flag OFF on previews): venue booking cards unchanged, no "Pay online".

## Finish
Status file: head; migration SQL (if any); files; tests; **What this touches** (venue bookings, event go-live, webhook, refunds); Human check on QA (test mode): Poonam (venue owner) connects the spare Razorpay account (TxVEuRQ7UcKdtM) → Mausami requests Poonam's venue → Poonam accepts → Mausami "Pay online" ₹X with test card → booking CONFIRMED automatically → Mausami cancels event → refund appears in the spare account's test dashboard.
