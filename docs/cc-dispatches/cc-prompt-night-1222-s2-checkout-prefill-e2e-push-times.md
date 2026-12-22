# CC dispatch: 22 Dec night — S2 checkout prefill, e2e pushes to real phones, venue "times changed" false alarm (3 items)

> **Normal rules.** Create branch **`fix/s2-prefill-push-times-1222`** off current `origin/qa`. Small commits, last no `[wip]`, push after each. **90-min limit**; push a coherent finished part and list what is left. **Commit nothing named cc-autopilot-status.md. No workflow edits. No QA data changes. No CI e2e runs.** Locales last (only if copy changes), one per commit. Self-tests + tsc + build green. T1. Every fix leaves a permanent test (docs/testing-rules.md).

## 1. Razorpay checkout prefill
- Ticket checkout (OAuth path, R2): prefill `prefill.email` (already) **and** `prefill.contact` with the buyer's **verified** phone (E.164 without +, as Razorpay expects) when present; never send an unverified phone.
- Venue "Pay online" checkout (R3): prefill organiser's email and verified phone the same way (today nothing is prefilled).
- Self-test: prefill builder (verified phone → contact; unverified/none → omitted; email always).

## 2. E2E runs must not push to real people's phones
On 22 Dec Poonam's real phone (QA user, venue owner) received pushes like "You've been tagged … E2E Tag reach 1440 …" and "You're in the lineup! … E2E Fixture …". Find which specs create data that notifies **real QA users** (not e2e-created users) — e.g. tagging a real user as companion, approving a fixture application on a real venue/event, booking requests to real venues. Fix in the **specs/fixtures** (use e2e-owned users/venues, or mock push for those flows) — do not weaken the product. If a product-side guard is cleaner (e.g. skip web-push for recipients when the actor is an e2e account flagged in the DB), propose it in the status file but don't build without approval. Add a guard test that fails if a spec targets a known real QA account id/login (Mausami AFA2612002340, Poonam AFA2612002499, Atul AFA2609000463, Omkar AFA2609000461, Hrithik AFA2609000462) for push-producing actions.

## 3. Venue card "Event times changed after acceptance" false alarm
Seen on Read My Room (venue booking 18:00–21:01, accepted earlier as 3.5 hr). Suspect: the check compares the accepted snapshot hours (old 3.5 h rounding rule) with a recomputed value under the current rule (BUG-2612-047 duration/rounding change), not the actual start/end times. Fix: flag "times changed" only when the event's **start or end time (or date)** differs from the accepted snapshot; never because of a rounding-rule change. Regression self-test with that exact case (18:00–21:01, snapshot 3.5 h).

## Finish
Status file: head; files; tests; What this touches (checkout prefill, e2e fixtures, venue badge); Human check on QA: ticket checkout shows phone prefilled for a phone-verified buyer; venue Pay online shows email prefilled; next e2e run → no pushes on real phones; Read My Room-type booking no longer shows "times changed".
