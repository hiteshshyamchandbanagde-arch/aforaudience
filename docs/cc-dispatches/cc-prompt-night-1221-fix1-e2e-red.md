# CC dispatch: NIGHT 21 Dec — FIX-1: make the night branch's e2e green (Tier-1 run on beb579b: 489 passed, 19 failed)

> **Night-run exception (TONIGHT ONLY).** Existing branch **`night/2026-12-21`** (check out from origin; rebase on origin/qa if it moved; never merge). One commit per item below (revertable alone); last commit no `[wip]`, others `[wip]`; push after each. **60-min limit.** **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*`. No migrations. No QA data changes** (Hitesh's manual-QA rows on QA personas stay — see 4). **No CI e2e runs**, but DO run each touched spec locally against a local `npm run build && npm start` (or `next dev`) with the QA DB, chromium-desktop + mobile-chrome, and report pass/fail. T2 applies: no skip/only/fixme, no timeouts raised, no assertions deleted; every changed existing test is justified in one line in the status file (behaviour change approved tonight, or data-independence per `docs/e2e-data-dependence.md`).

Failures (CI run 50838219243, preview of beb579b):

## 1. GEN-2612-016 renamed the heading — `e2e/registration.spec.ts:118` (both projects)
Expects heading `/you.re going/i`; the screen now says "You're in – N seat(s)". Approved copy change → update the assertion to the new heading (keep the seat/amount checks). Grep ALL specs for `you.re going` / "You're going" heading assertions and update the same way.

## 2. G3b confirm dialog — `e2e/direct-pay-honesty.spec.ts:77` (both)
Venue owner accept → success toast never appears: the spec doesn't click the new confirm. Add `[data-afa-confirm-ok]` click (same as flex-requests-badge). Grep every spec that clicks approve/reject/accept/decline/confirm-payment buttons and add the confirm step where missing (the dialog is approved behaviour, BUG-2612-035). If the toast still doesn't show after confirming, it's a product bug (toast-dedupe from 032 or dialog swallowing it) — fix the product.

## 3. 029 tag-friends button changed the My Tickets card — `e2e/ticket-actions.spec.ts:53` + `:57` (mobile, screenshot 340×296 → 340×354)
Check the screenshot: the extra height must be ONLY the new "Tag friends" action and must still meet the spec's own rules (labels on one line, 44px targets). If so, regenerate the two baselines (linux, the same way the repo generates them) and justify. If anything else moved, fix the layout instead.

## 4. Data dependence on Hitesh's manual QA (NOT regressions; QA DB, today 10:21 UTC Hitesh created "Read My Room - HAHAHA !!!" `cmxx4k2dv000002nqee72p9nz` with Hrithik applied + buy-in)
- `e2e/artist-browse-events.spec.ts:97` — expects Hrithik's poster QR to point at fixed `qa-demo-event-full-5`; real data now has a nearer upcoming event. Make the expectation data-independent: compute the event the page actually shows (e.g. read the first card's event id from the DOM / query the same ordering from DB) and assert the QR equals `${origin}/events/${thatId}` — the point of BUG-2610-023 is the ORIGIN, keep that strict.
- `e2e/application-closed.spec.ts:105` — "Hrithik has no direct-pay slots" precondition fails (3 found) because of the manual buy-in. Scope the precondition/assertions to the spec's own fixture events instead of "Hrithik has none at all" (follow docs/e2e-data-dependence.md).
- `e2e/dashboard-i18n-artist.spec.ts:166` (mobile, mr) — "English left on the Artist dashboard" (+6). First check WHAT is left: if it's user data (event titles like "Read My Room - HAHAHA !!!", names) → exclude user-data nodes the way the spec already does for data; if it's UI strings added tonight (confirm dialog copy, tag friends, cancel event, going copy) → that's a real missing translation: add the mr (and every locale) strings.

## 5. `e2e/ticket-download-error.spec.ts:16` (new spec, mobile)
Retry href has a trailing slash (`…/ticket/`) vs expected `…/ticket`. Make the product link exactly `/api/bookings/<id>/ticket` (no trailing slash; check trailingSlash config / how the href is built).

## 6. `e2e/ticket-past-free.spec.ts:103` (mobile) — "[Tickets B] a ₹0 booking reads Free on its card and in its cancel sheet"
053 removed the paid line on FREE bookings. Decision: **FREE (₹0) booking keeps its `[data-afa-refund-line="paid"]` line reading "Free"** (no refund line); **PAY_AT_ENTRY** shows the new "You haven't paid anything…" copy. Fix the product, extend refund-policy.test for the FREE case. Don't change this spec.

## 7. `e2e/companion-tagging-reach.spec.ts:35` (new spec, desktop) — tag row for Hrithik not found
Find out why (search/tag list source, consent/eligibility filter, the throwaway user setup, timing) and fix the product or the spec's setup — not by weakening the assertion.

## 8. `e2e/admin-paid-bookings.spec.ts:20` (mobile, smoke) — "Error reading storage state e2e/.auth/temp-admin.json"
Probably infra ordering in the smoke step (temp-admin storage created by another spec/setup that didn't run in this tier). Check whether tonight's changes (045 sign-out/no-store, SessionGuard, /register redirect, sw-cache) broke the setup that writes temp-admin.json. Fix the cause; report.

## Also
G2 (0d5d5e6) touched sign-in/session/SW: run `e2e/registration.spec.ts`, the auth setup project, and `e2e/push-account-switch.mobile.spec.ts` locally too and report.

## Finish
Status file: head; per item: cause (product / test / data), fix, local result both projects; list of changed existing tests with one-line justification; tsc/build/self-tests. **What this touches.**
