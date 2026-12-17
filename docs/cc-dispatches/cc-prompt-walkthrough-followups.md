# CC dispatch: 30 Nov walkthrough follow-ups — 3 small fixes

> **New branch `fix/walkthrough-followups` off `origin/qa`.** Small commits, one dictionary file per edit/commit; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit`. No local Playwright.

## 1. Ticket Price + reworded +1 hint in the other 11 locales
#796 (8 Dec) changed English only: venue page label "Ticket Price" (`ticketPrice`, `seatsAndPrice`, `ticketPriceLabel` near en.ts L1377/L1528/L1541) and the reworded +1 hint for artists (en.ts ~L1247 block "30 Nov 2026 - gig cards"; the hint no longer mentions a "spot fee"). Find every key #796 changed in `en.ts` (git log -p for #796 on `src/lib/i18n/dictionaries/en.ts`) and translate the same keys in all 11 other dictionaries (hi, mr, bn, gu, ta, te?, kn?, ml?, pa?, de, es — use the actual list in `src/lib/i18n/dictionaries/`). Natural wording, not word-for-word; keep `{placeholders}` exactly. `scripts/i18n-untranslated` / dictionary tests must stay green and should now flag none of these keys.

## 2. You're-going screen: "supporting {event title}'s show"
After an artist's +1 / supporter booking, the You're-going screen says "supporting {event title}'s show". It should name the **artist** the supporter is +1 for (`{artistName}`), falling back to the organiser's name, then to the event title as "supporting the show at {event}" only if neither exists. Find the string (grep "supporting" across `src/lib/i18n/dictionaries`, `src/app/tickets`, `src/lib/pay-at-entry.ts`, `src/app/api/bookings/[id]/route.ts`). Change en + the 11 locales. Regression test: a self-test on the pure helper that builds the line (fails on origin/qa), plus extend an existing e2e that reaches this screen if one exists (don't create new fixtures).

## 3. Bug: "₹300 marked as refunded to the artist" with no refund
`src/app/dashboard/organiser/events/[id]/page.tsx` ~L453 renders `d.buyInRefunded` for any cancelled Buy-in slot whose `buyInRefundStatus` is not `WALLET_CREDITED` — including `null` (direct-pay, nothing was ever paid through AFA, no refund happened). Fix: show the refunded line only when the status actually says refunded; for `null` show nothing (or the existing neutral cancelled text if there is one). Extract the decision into a pure helper + self-test covering null / WALLET_CREDITED / refunded statuses (null case fails on origin/qa). Log it in the status file as a new BUG ticket number from `CodeCounter` is chat's job — just call it "buy-in refunded text" in commits.

## Finish
Status file: pushed head, before/after per fix, locales touched. Human check (Hitesh): venue page "Ticket Price" in Hindi/Marathi; You're-going line after a +1 booking; cancelled buy-in slot on organiser event page shows no refund line.
