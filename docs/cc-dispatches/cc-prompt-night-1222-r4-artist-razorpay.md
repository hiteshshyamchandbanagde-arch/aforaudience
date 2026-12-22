# CC dispatch: 22 Dec night — R4 artists "Connect Razorpay" + artist payments online (GEN-2612-025) — flag RAZORPAY_CONNECT

> **Normal rules.** Create branch **`feat/r4-artist-razorpay-1222`** off current `origin/qa` (R1–R3 + R2 refund fix merged). Small commits, last no `[wip]`, push after each. **90-min limit**; push a coherent finished part and list what is left. **Commit nothing named cc-autopilot-status.md. No workflow edits. No QA data changes. No CI e2e runs.** Locales last, one per commit, all 12. Self-tests + tsc + build green. T1. Design tokens; confirms via ConfirmActionDialog.
> **Schema:** at most ONE additive migration `20261222200000_razorpay_connect_artist` (e.g. nullable `artistId` on `OrganiserRazorpayConnection`, unique per mode, FK cascade; online-payment + owed-refund columns on the artist application/lineup row mirroring R3's `online*` + the R2-fix refund columns). Keep RLS. Chat applies to QA; SQL in the status file.
> **Flag:** only when `isFlagOn('RAZORPAY_CONNECT')`; otherwise today's direct-pay artist flow is untouched.
> **Chat will NOT merge this tonight** — Hitesh confirms the defaults below in the morning. Build it so the defaults are easy to change (one rules module).

## Defaults (Hitesh said yes to artists getting Razorpay on 22 Dec; details are chat's proposal, marked for confirmation)
- Artists can **Connect Razorpay** exactly like organisers/venue owners (reuse R1/R3: start/callback/refresh/disconnect with `?as=artist`, encrypted tokens). Card on the artist's Account Settings under a "Payments" sub-heading.
- **Buy-in (artist pays organiser):** when an application with Buy-in terms is APPROVED and the **organiser** is CONNECTED, the artist sees **"Pay buy-in online ₹X"** (checkout on the organiser's account) next to today's direct option. On verified capture (signature + partner webhook, mapped by account_id + notes.artistApplicationId) → buy-in marked paid; pushes to both.
- **Paid (organiser pays artist):** when the **artist** is CONNECTED, the organiser sees **"Pay artist online ₹X"** (checkout on the artist's account) next to today's direct option. Capture → marked paid; pushes to both.
- **No AforAudience fee** on artist payments (like venue). Razorpay MDR is the receiving account's.
- **Refunds:** event cancelled by organiser → online-paid **buy-in** refunded in full to the artist from the organiser's account. Artist withdraws before the event → buy-in refund per the same rule as today's direct flow text (if none, full refund ≥ 7 days before, none after — put in the rules module, flagged for Hitesh). Organiser-paid artist fees on cancellation: **no automatic refund** (show "agree with the artist"), flagged for Hitesh. All refunds use the R2-fix owed/FAILED/retry flow (balance may be low).
- Amount = the approved/negotiated amount stored on the application (never recomputed).

## Tests
Self-tests: who-can-pay-online table (flag × which side connected × terms × application state), amount source, webhook mapping for artist payments, refund decision table. Spec (flag OFF on previews): artist application cards unchanged, no "Pay online" buttons, no Connect card change.

## Finish
Status file: head; migration SQL; files; tests; **What this touches**; **Decisions to confirm** (list the defaults above); Human check on QA (test mode): artist (Hrithik) connects the spare Razorpay account TxVEuRQ7UcKdtM → Mausami's event with Buy-in ₹X → Hrithik applies → Mausami approves → Hrithik "Pay buy-in online" (domestic test card 5267 3181 8797 5449) → paid on both sides; Paid-terms event → Mausami "Pay artist online" → Hrithik's account.
