# CC dispatch: batch 2 - two outdated tests of the short test (PR #868, run 51564097065)

> Work on the EXISTING branch **`batch/1225`** (d9913dc1 or later). **40-min limit. TEST FILES ONLY** (e2e/): no change under src/, prisma/, .github/. A real app bug stays red and is reported. Commit and push per item (`[wip]` on all but the LAST commit). No PR, no merge. Nothing loosened, no threshold raised, no skip.

Short test: 250 passed, 4 failed. Chat read all four; both causes are decided behaviour:
1. `ticket-qr.spec.ts` "[GEN-2609-006]" (both sizes): it expects "Cancel ticket" on every upcoming confirmed card. Atul's ticket for Radhe Open Mic (27 Dec) was scanned at the door on 23 Dec, and a ticket used at the door cannot be cancelled (decided 23 Dec, B4). Read the state from the API answer the test already has (`checkedInAt`, `attendance` ATTENDED, `usedAtDoor`, `entryPaidAt`): used = NO Cancel button (count 0), not used and upcoming = Cancel button visible. Both directions asserted, so the test gets stricter.
2. `legal-pages.spec.ts` refund policy picture: the page has the new section "4a. If the date, time, city or venue changes" (B4 part 2). LOOK at old and new at 390 and 1440: only that section may be added, everything below it moved down unchanged. Assert its heading and "full refund, booking fee included" in text, then re-record both sizes.
3. Look for the same two outdated ideas elsewhere, so that the full test does not find them: other specs that expect a Cancel button on a persona's real tickets, and pictures or question counts of the FAQ page (it has one new question). Correct what is really outdated, same way.

Run every changed spec file TWICE, both sizes, retries 0, against the branch preview or a local build. Both rounds green.
Status file: head; per item the change and what you saw in the pictures; round 1 and round 2 counts per file.
