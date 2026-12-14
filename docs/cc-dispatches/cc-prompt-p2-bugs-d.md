# CC dispatch: batch D — BUG-2612-007, BUG-2612-005, BUG-2612-002 (Hitesh manual QA 13–14 Dec)

> **New branch `fix/p2-bugs-d` off `origin/qa`.** Small commits, one dictionary file per edit/commit; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit`. No local Playwright. Do not touch QA DB data. No new colours/sizes outside design tokens (checker must stay green).

## 1. BUG-2612-007 — Lineup builder unusable on mobile
`src/app/dashboard/organiser/events/[id]/lineup/page.tsx`, `SortableRow` (~L90-165): one non-wrapping flex row (drag handle, slot no., name column flex:1/minWidth:0, Vouch Featured pill nowrap, Buy-in badge, 56px duration input + "min", Message button). At ~390px the name column shrinks to 0 → artist name invisible, time wraps to 4 lines, row overflows → whole page scrolls sideways (bottom tab bar cut off).
- At narrow widths make the row two lines: line 1 = handle · slot · **artist name** (ellipsis) + start–end time on one line; line 2 = Vouch · compensation badge · duration · Message (flex-wrap). Desktop (≥ 768px) unchanged.
- Page must not overflow horizontally at 390px.
- e2e: extend the existing lineup spec if there is one (grep `lineup` in `e2e/`) at 390: artist name visible and `document.documentElement.scrollWidth <= window.innerWidth`. Screenshot baselines at 390 + 1440 if the spec takes them (Rule-4 refresh allowed for this page only, justify in status).

## 2. BUG-2612-005 — "Become an Artist" works with no genre
`src/app/profile/page.tsx` `applyArtist()` (~L545) and `src/app/api/artists/apply/route.ts` (~L44-54) accept `genre: []`. Two QA artists went live with no genre (invisible to genre filters). The page comment (GEN-2608-036) already says "Artist needs a genre pick".
- Server: 400 with a clear message when the cleaned genre list is empty. Pure validation helper + self-test `scripts/artist-apply-genre.test.ts` (fails on origin/qa).
- Client: disable "Become an Artist" until ≥ 1 genre is picked, with an inline hint under the GenrePicker (not a page-top banner). New keys en + 11 locales.
- Existing genre-less artists: no data change; just make sure the artist dashboard shows a "Add your genre" nudge if `genre` is empty (link to Edit Profile).

## 3. BUG-2612-002 — Post-signup Welcome screens have no brand
`src/components/WelcomeSequence.tsx`: step 1 "Welcome to AforAudience" renders the name as plain text; the final "You're all set" card has no brand. Use the **existing** components only — no new design: `src/components/brand/BrandWordmark.tsx` (red-A wordmark) for "AforAudience" in the step-1 heading, and a small `NewLogoMark` above the step-1 heading and on the final card. Respect the current `?newlogo` / NewLogoProvider behaviour (default after #816). Keep heading text translatable (wordmark replaces only the brand name part).

## Finish
Status file: pushed head, before/after per bug, files touched. Human check (Hitesh): organiser Lineup page on phone shows names, no sideways scroll; "Become an Artist" blocked without a genre; signup welcome + all-set screens show the logo and red-A wordmark.
