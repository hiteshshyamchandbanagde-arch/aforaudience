# CC dispatch: 23 Dec evening, B5 FIX-2 - two failures of the new application card

> Work on the EXISTING branch **`feat/needs-action-1223`** (PR #862). **25-min limit, small.** Rebase on `origin/qa` (#861 is merged there; drop its duplicate commits). No migration, no workflow edits. The LAST commit has no `[wip]`.

E2E (preview) job 158698749018: 228 passed, 8 failed, all from the new organiser application card.
1. **Real bug, 6 failures** (`e2e/dashboard-i18n-organiser.spec.ts:225`, hi, mr, de): the card prints the artist's art form ("Poetry") in English. Show it with the existing translated art-form/genre labels; if there are none for a value, keep the stored text only for free-typed values. Check the card's other new text (rating, buy-in choice) in the same way. Do not touch the spec's allow-list.
2. **Intended design change, 2 failures** (`e2e/application-closed.spec.ts:54`, organiser row at 390 and 1440: 60 px high became 126 and 75). Look at the actual images first: the row must show the photo, art form, rating and Closed pill cleanly, with nothing cut off or overlapping. If it looks wrong, fix the card. If it is right, re-record only `application-closed-organiser-390` and `-1440`.
3. Run a quick search for other baselines that show this card.

Tests: a pure or wiring test for the translated art form (failing before, passing after). tsc, all `scripts/*.test.ts`, token check and ratchet (BASE_REF=origin/qa).
Status file: head; what the images showed; before/after.
