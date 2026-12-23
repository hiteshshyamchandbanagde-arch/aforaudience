# CC dispatch: 23 Dec evening, B123 FIX-3 - screenshot specs that move by a fraction of a pixel

> Work on the EXISTING branch **`fix/artist-cancel-1223`** (it now holds B1 + B2 + B3). **20-min limit, keep it small.** No app code change unless you find a real bug, no migration, no workflow edits. The LAST commit has no `[wip]`.

E2E (preview) run 51338617629 on this branch (before B3 was added): 350 passed, 8 failed. No B1/B2 spec failed.

1. `e2e/ticket-qr.spec.ts:79` expected 11 "Confirmed", got 12. Cause: Atul holds an ACCEPTED guest tag on a REFUNDED booking, and qa still shows that guest card with a "Confirmed" pill. B3 fixes the app (`/api/companions/mine` returns only CONFIRMED bookings). But a real guest card would still break this count, so make the spec count badges on the booking cards only (exclude the guest-seat section, add a data attribute there if none exists). Do not loosen the check: every confirmed booking still needs exactly one card.
2. Screenshot specs off by one pixel in height or a few hundred pixels:
   - `e2e/ticket-actions.spec.ts` 1440: 366x354 expected, 366x355 received
   - `e2e/application-closed.spec.ts` 390: 342x104 expected, 342x105 received
   - `e2e/unfinished-checkout.spec.ts` 1440: 470 pixels
   Suspected cause: more content above the element (today's QA phone tests), so it starts at a fractional y. **Confirm it first**: download the run's `playwright-test-results` artifact and look at the expected/actual/diff images. If any of them shows a real visual change, stop and report it.
   If it is the fractional position: add one shared helper in `e2e/` that shifts the element to a whole-pixel position just before the shot (e.g. measure `getBoundingClientRect()`, offset by the fraction), and use it in those three specs. **Do not raise maxDiffPixelRatio, do not update baselines, no skip.**

Checks: tsc; `scripts/*.test.ts`; `node scripts/check-design-tokens.js` and `node scripts/design-token-ratchet.js` with BASE_REF=origin/qa. Do not run e2e against QA (it does not have this branch's code); CI runs it on the preview.

Status file: head; what the diff images showed; what changed.
