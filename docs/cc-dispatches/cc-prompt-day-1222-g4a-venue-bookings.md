# CC dispatch: 22 Dec (day) — G4a venue bookings polish (BUG-2612-036 cash-only UI · 038 badge · 040 empty state · 043 Past Requests · 046 "Hourly" twice)

> **Normal rules (night exception is over).** Create branch **`fix/g4a-venue-bookings-1222`** off `origin/qa`. Each ticket = its own commit(s); locale dictionaries + `e2e/impact-map.json` LAST, one dictionary per commit, all 12 locales. Every commit except the last ends `[wip]`; push after every commit. **60-min limit**; push finished tickets, say what is left. **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*`. No DB migrations / schema changes. No QA data changes. No CI e2e runs** (chat opens the PR with the short run). Specs at 390 + 1440 for UI changes. Unit self-tests + `npx tsc --noEmit` + `npm run build` green before the last push. Design tokens only. Every confirm uses the shared ConfirmActionDialog (BUG-2612-035). Decisions below are made; do not ask. T1: regression test failing on origin/qa per bug.

## BUG-2612-036 — cash-only venue booking shows a UPI UTR field + "by UPI or cash"
Venue with no UPI ID on file = cash-only. **Organiser** Venue Requests card (and organiser event page pay box): today "Cash only — no UPI ID on file. Pay the owner in person." then "Pay … directly by UPI or cash." then a "UPI reference (UTR) — 12 digits" field. Fix for cash-only: no UTR field, no "by UPI" line, one plain "I've paid in cash" button (in the confirm dialog). **Owner** side for a cash booking marked paid: today "No reference given · Check this number in your bank or UPI app before confirming" + payer box "by UPI or cash" → "Marked paid in cash — confirm once you have the money in hand." **Both sides:** after PAYMENT MARKED, hide/replace the "Expires {date}" line (no expiry once marked paid). Venue WITH UPI: unchanged. **Do NOT change the 48 h expiry rule itself** (open question for Hitesh). Self-test the pure "payment mode copy" chooser; spec on a cash-only fixture (T6 throwaway data).

## BUG-2612-038 — owner Bookings badge stays after Confirm payment received
Tab badge / sidebar dot must reflect only items needing the OWNER's action and refresh after any action (accept / reject / confirm payment / cancel) without a reload (revalidate the count source / invalidate the query). Self-test the "needs owner action" predicate; spec: confirm payment → badge gone.

## BUG-2612-040 — venue Bookings empty state
New owner sees three full-height ₹0 tiles + accounting note, no guidance. With zero bookings ever: a short card — "No booking requests yet" + what happens next ("Organisers find your venue and send a request; you'll get a notification") + actions: Share venue link (existing share helper), Check rates & photos (→ venue edit). Hide the ₹0 tiles (or one compact row) until the first booking. Calendar stays folded. Spec 390 + 1440 with an owner that has no bookings.

## BUG-2612-043 — upcoming bookings listed under "Past Requests" and twice
`/dashboard/venue/bookings`: future CONFIRMED bookings appear under "Past Requests" AND in "Venue bookings – direct payment". Split by EVENT DATE: "Upcoming" (event date ≥ today, not cancelled/declined) and "Past" (event date < today, or cancelled/declined/expired); each booking listed exactly once on the page. Self-test the grouping function; spec.

## BUG-2612-046 — venue card shows "Hourly" twice
Card shows rate type "Hourly" + "Hourly · ₹2,000/hr". Show once: "₹2,000/hr" (with the rate-type label only where it adds info, e.g. "Flexible – rate on request"). Check every venue card/list variant. Spec.

## Finish
Status file: head; per ticket: root cause, files, tests + fail-on-qa evidence; tsc/build; **What this touches.** **Human check (Hitesh):** cash-only booking: organiser sees "I've paid in cash" (no UTR), owner sees "Marked paid in cash…", no Expires after paid; badge clears after confirm; new owner empty state; upcoming vs past split; "Hourly" once.
