# CC dispatch: small fixes BUG-2609-069, BUG-2609-064, BUG-2612-012 (18 Dec)

> **New branch `fix/small-069-064-012` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 50-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. No local Playwright. No QA DB changes. Design tokens only. Read `docs/design.md` first. Open PRs #829–#832 exist: if origin/qa moves, rebase, never merge. One dictionary file per commit.

## Decisions (chat, delegated by Hitesh 18 Dec; do not ask)
1. **BUG-2609-069 — Seat Map Builder new level uses `window.prompt()`** (`src/app/dashboard/venue/[id]/seat-map/page.tsx`). Replace with an in-app dialog: reuse `src/components/ConfirmDialog.tsx` if it supports a text input, else add a small `PromptDialog` beside it in the same style (dark surface, tokens, focus trap, Enter = save, Esc = cancel, empty name blocked with an inline error). Default value as today. Also grep `confirm(`/`alert(` in that page (BUG-2609-086 was about native dialogs there) and route any left to ConfirmDialog.
2. **BUG-2609-064 — hydration warning from the intro splash in `src/app/layout.tsx`.** Find what differs between server and first client render (e.g. a `localStorage`/`matchMedia`/date read during render, or a script that mutates the DOM before hydration). Fix at the source (move the read into `useEffect`, or render the same markup on both and toggle after mount; `suppressHydrationWarning` only on the single element that an inline pre-hydration script legitimately changes, with a comment). The intro must look and time exactly as now.
3. **BUG-2612-012 — flaky artist Browse Events Retry** (Retry races a late city auto-apply; seen only in CI). Fix the race in the app if it is real (the Retry fetch must use the current city/filters, and a late auto-apply must not overwrite a newer result: track a request id and drop stale responses); then make the e2e wait for the right response rather than a timeout. No `test.fixme`, no raised timeouts.

## Tests
- 069: e2e on the seat-map page: adding a level opens the in-app dialog (no native dialog fires — `page.on('dialog')` fails the test), typing a name adds it.
- 064: e2e on `/` that collects console messages and fails on "Hydration" / "did not match" (390 + 1440).
- 012: a self-test for the stale-response guard (pure helper), and the existing spec made deterministic.

## Finish
Status file: pushed head, before/after per ticket, files touched, any changed test justified. Human check (Hitesh): seat map → add level shows the app's own box; intro still looks the same.
