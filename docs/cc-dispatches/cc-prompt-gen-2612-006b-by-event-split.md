# CC dispatch: GEN-2612-006 follow-up, By event + charts use the Collected split (19 Dec)

> **New branch `fix/gen-2612-006b-by-event-split` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 45-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. No local Playwright. Do not change QA DB data. Design tokens only. Read `docs/design.md` first.

## Problem (Hitesh's Human check, 19 Dec)
Omkar's Sales page on QA: cards are right (Collected ₹3,970, Due ₹0, ₹1,200 no-shows), but the **By event** table's Revenue column still sums every CONFIRMED booking incl. no-shows (rows add up to ₹5,170). The **Revenue over time** chart does the same. Numbers on one page disagree.

## Decisions (chat, Hitesh OK'd 19 Dec; do not ask)
This replaces the 18 Dec "timeline keeps today's maths" decision.
- Same rule everywhere on organiser sales pages, using `src/lib/sales-split.ts` (amount = `subtotalAmount + bookingFeeAmount`, CONFIRMED only).
- **By event** (`/api/organisers/sales-overview` → organiser Sales page): per event return `collected`, `dueAtEntry`, `noShow` (keep `revenue`, `ticketsSold`, `bookings` for compatibility). Column header **Collected** (existing `sales.collected` key) shows `collected`; under it a small muted line only when > 0: due at entry (existing `sales.dueAtEntry` label + amount) and/or the existing `sales.noShowNotCollected` text. Sort by `collected` desc. Rows must add up to the Collected card.
- **Revenue over time**, organiser overview and per-event (`/api/events/[id]/sales`) chart: plot only Collected amounts (same booking-date bucketing). Per-event chart currently uses `subtotalAmount` only: switch to the split amount so it matches the cards. Seats series unchanged.
- No new i18n keys. Venue sales and admin revenue untouched.

## Build
1. `src/lib/sales-split.ts`: export a pure per-booking classifier (e.g. `classifySale(b) → 'collected' | 'due' | 'noShow' | null`) and use it inside `splitSales` (behaviour unchanged). Extend `scripts/sales-split.test.ts` with cases for it (fails on origin/qa: export absent), plus a "per-event sums equal overall split" case.
2. APIs as above, one route per commit.
3. UI: organiser Sales By event column + sub-line; both charts fed the collected series. 390 must fit without horizontal scroll.
4. e2e: in the existing organiser sales spec, assert the By event header reads "Collected" and no "Revenue" header remains there; update any baseline this changes (justify in status file). 390 + 1440.

## Finish
Status file: pushed head, self-test before/after, files touched, any changed test or baseline justified. Human check (Hitesh): Omkar's Sales, By event rows add up to the Collected card; chart total matches Collected; one event's Sales chart matches its cards.
