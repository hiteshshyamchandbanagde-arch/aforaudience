# CC dispatch: 22 Dec night — S1 small fixes from the Razorpay phone test (copy + UX, 5 items)

> **Normal rules.** Create branch **`fix/s1-small-fixes-1222`** off current `origin/qa` (R2 refund fix #854 merged). Small commits, last no `[wip]`, push after each. **90-min limit**; push a coherent finished part and list what is left in the status file. **Commit nothing named cc-autopilot-status.md. No workflow edits. No QA data changes. No CI e2e runs.** Locales last, one per commit, all 12. Self-tests + tsc + build green. T1. Design tokens. Every fix leaves a permanent test (docs/testing-rules.md).

## Items (Hitesh found these on QA phones, 22 Dec)
1. **Account Settings heading.** More → Account Settings opens a page headed "PUBLIC PROFILE / Edit Your Profile / This is what people see on your public … page" — but it also holds the Razorpay connect card (and other private settings). Check this for **every role** (organiser, artist, venue owner, audience). Fix: page heading "Account settings" with a short neutral subline; keep a separate sub-heading "Public profile" above the public fields only. Razorpay card sits under its own "Payments" sub-heading.
2. **Splash replay after Razorpay OAuth.** Returning from Razorpay (callback → settings page) replays the intro/splash video. The splash must not play on the OAuth return (and generally not on in-app redirects within the same session) — only on a real first visit as today.
3. **"Venue request accepted - pay the owner" push** (to organiser): when the owner is Razorpay-CONNECTED and flag RAZORPAY_CONNECT on, say "…Pay ₹X online or directly by <deadline>…" (online first). Unchanged when not connected.
4. **Venue owner Booking Requests page copy:** "Revenue is gross rental income (not netted against the platform's flat booking fee)" — venue owners pay **no** AforAudience fee. Reword to "Revenue is gross rental income. Multi-day bookings are marked on their start date only." (all 12 locales).
5. **Section heading "Venue bookings · direct payment"** (owner Bookings page and organiser Venue Requests page) now also lists bookings paid online. Rename to "Venue bookings · payments" (all 12 locales).

## Tests
Spec(s) under e2e/ for 1, 4, 5 (copy/headings per role) and a self-test for 3 (push text choice: connected vs not) and 2 (splash suppressed when coming back from `/api/razorpay/oauth/callback` / a `?rzp=` return marker — whatever the code uses).

## Finish
Status file: head; files; tests; What this touches; Human check on QA (phones): Account Settings heading per role; connect/disconnect Razorpay → no splash; accept a venue request for a connected owner → push says "online or directly"; owner Bookings copy + headings.
