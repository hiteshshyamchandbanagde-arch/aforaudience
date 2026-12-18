# CC dispatch: GEN-2612-006, Sales "Gross revenue" → Collected vs Due at entry (18 Dec)

> **New branch `feat/gen-2612-006-sales-split` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. No local Playwright. Do not change QA DB data. Use design tokens only (no new literals). Read `docs/design.md` first.

## Problem (Hitesh, 15 Dec, follow-up of BUG-2612-008)
Organiser Sales shows pay-at-entry money as "Gross Revenue" though AFA collects nothing and the organiser has not been paid yet. Also the revenue-over-time x-axis labels are rotated/unclear.

## Decisions (chat, delegated by Hitesh 18 Dec; do not ask)
Only CONFIRMED bookings count (unchanged). Per booking amount = `subtotalAmount + bookingFeeAmount` as today.
- **Collected** = `paymentMethod !== 'AT_ENTRY'` (paid online), plus `AT_ENTRY` with `attendance === 'ATTENDED'` (checked in = paid at the door; there is no separate mark-paid).
- **Due at entry** = `AT_ENTRY` with `attendance === 'RESERVED'`.
- **No-show** = `AT_ENTRY` with `attendance === 'NO_SHOW'`: in neither total; show as a small muted line "₹X not collected (no-shows)" only when > 0.
- **Expected total** (replaces "Gross Revenue" label) = Collected + Due at entry. Keep the existing `grossRevenue` API field for compatibility, but the UI shows the three figures.
- When an organiser/event has no AT_ENTRY bookings, show only Collected (no empty "Due at entry ₹0" tile).
- Timeline chart keeps plotting booking-date revenue as today (no change in maths); only fix the x-axis: horizontal, short IST dates (e.g. "15 Dec"), fewer ticks so labels never overlap at 390.

## Build
1. Pure helper `src/lib/sales-split.ts`: `splitSales(bookings: {status, paymentMethod, attendance, subtotalAmount, bookingFeeAmount}[]) → { collected, dueAtEntry, noShow, expectedTotal }` (non-CONFIRMED ignored). Self-test `scripts/sales-split.test.ts` (must fail on origin/qa: helper absent): online confirmed → collected; AT_ENTRY reserved → due; AT_ENTRY attended → collected; AT_ENTRY no-show → noShow only; PENDING/CANCELLED/REFUNDED → nothing; free ₹0 booking → no effect.
2. APIs: `src/app/api/organisers/sales-overview/route.ts` and `src/app/api/events/[id]/sales/route.ts` select `paymentMethod`, `attendance` and return `collected`, `dueAtEntry`, `noShow` (all-time totals; for the per-event route respect the existing `range` the same way gross does). Keep every existing field.
3. UI: `src/app/dashboard/organiser/sales/page.tsx` and `src/app/dashboard/organiser/events/[id]/sales/page.tsx`: replace the Gross Revenue stat with Collected + Due at entry (+ Expected total as the sub-line), per the decisions above. Existing stat-card component/styles; mobile 390 must fit without horizontal scroll.
4. i18n: new keys (e.g. `sales.collected` "Collected", `sales.dueAtEntry` "Due at entry", `sales.expectedTotal` "Expected total", `sales.noShowNotCollected` "{amount} not collected (no-shows)") in en + all 11 other dictionaries, natural wording, one dictionary file per commit.
5. e2e: extend the existing organiser sales spec (grep `e2e/` for `sales` + `Gross Revenue`) to assert the new labels and that the x-axis labels are not rotated; update any assertion/baseline that names "Gross Revenue" (justify in status file). 390 + 1440. No new fixtures; reuse existing seeded pay-at-entry data if present, else assert labels only.

## Finish
Status file: pushed head, before/after (self-test fails on qa, passes on branch), files touched, any changed test justified. Human check (Hitesh): Omkar's Sales page and one event's Sales page on a phone: Collected / Due at entry read correctly; check in one pay-at-entry guest → amount moves from Due to Collected; chart dates readable.
