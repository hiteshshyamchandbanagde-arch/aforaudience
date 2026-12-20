# CC dispatch: #836 Past Requests row under the phone bottom nav (20 Dec)

> **Continue on `fix/bug-2612-019-bookings-action-first`** (PR #836, head ec148f5). Do not rebase. Small commits; every commit except the last ends `[wip]`. 30-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** No QA data changes.
> **e2e (Hitesh OK 20 Dec, #836 only):** you may run only `e2e/venue-past-requests-icons.spec.ts` and `e2e/venue-bookings-action-first.spec.ts` (both projects) against the #836 preview — max 4 runs in total. Plus one throwaway Playwright probe script (not committed) for step 1.

## Context
Your last run (50628533374) found the new 390 capture shows the fixed bottom tab bar (MY VENUES/BOOKINGS/SALES/REQUESTS/MORE) drawn over the Past Requests row — CONFIRMED chip, Message Organiser button and the date hidden. Good stop. Now find out if a real user is affected.

## 1. Decide: product bug or test artifact (evidence in the status file)
On the preview at 390 as Vinayak (same mocked `/api/venues/my-bookings` as the spec), scroll the page to the very bottom (`window.scrollTo(0, document.body.scrollHeight)`) and compare the last Past Requests row's bounding box with the bottom nav's top edge.
- **Row still under the nav at full scroll → PRODUCT BUG** (#836's collapsed calendar made the page short enough to expose missing bottom space). Fix: the dashboard page content needs bottom padding equal to the tab bar height (+ safe-area inset) on phones — fix it where the dashboard layout/main container is, using an existing token/var for the tab bar height (check how other dashboard pages avoid this; `docs/design.md`). Regression check in the spec: at full scroll the row's bottom ≤ nav top.
- **Row fully visible above the nav at full scroll → TEST ARTIFACT** (`scrollIntoViewIfNeeded` stops with the row at the viewport bottom, behind the fixed nav). Fix the spec: scroll the row to the centre (`row.evaluate(el => el.scrollIntoView({ block: 'center' }))`) before the screenshot. Do not hide the nav, do not mask, do not change thresholds.

## 2. Then
Re-run the two specs; update `past-request-row-390.png` only if the visible row (now unobstructed) genuinely differs, and check the new image shows the whole row (chip, date, button, ₹37,417). Desktop baseline must not change.
Status file: which case, the bounding-box numbers, files changed, before/after, baseline dimensions. **Human check (Hitesh):** on phone, venue Bookings → scroll to the bottom → last Past Request fully visible above the tab bar.
