# CC dispatch: 23 Dec night, B7 FIX-3 - older My Tickets specs after the intended changes (PR #863)

> Work on the EXISTING branch **`fix/phone-polish-1223`**. Rebase first on `origin/fix/e2e-isolated-shot-1223` if FIX-5 is not in `origin/qa` yet, otherwise on `origin/qa`. **25-min limit, small.** Test files only, plus at most a data attribute. No migration, no workflow edits. The LAST commit has no `[wip]`.

E2E (preview) job 158768705531: 460 passed, 11 failed, all on My Tickets, all from intended changes:
1. `ticket-qr.spec.ts:97`: "CANCELLED cards" expected 3, got 4. The new "Cancelled" section heading has the same text as the badge. Exclude the heading exactly (data attribute on the section heading); every cancelled booking must still have exactly one card.
2. `offline-tickets.spec.ts:192`, `ticket-actions.spec.ts:54` and `:58`, `unfinished-checkout.spec.ts`: ticket cards are 51 px taller (387 vs 336, 405 vs 354) because the QR is larger with a quiet zone. **Look at every expected / actual / diff image first.** Check: QR and hint not cut off, buttons on one line, nothing overlapping, unfinished-checkout strip itself unchanged. If anything looks wrong, fix the page. If right, re-record only these baselines with FIX-5's isolated-shot helper.
Checks: tsc, all `scripts/*.test.ts`, token check and ratchet (BASE_REF=origin/qa).
Status file: head; what each image showed; baselines changed.
