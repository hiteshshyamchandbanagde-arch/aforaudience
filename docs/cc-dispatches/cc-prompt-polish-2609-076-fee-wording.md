# CC dispatch: BUG-2609-076 polish + GEN-2609-009 fee wording (18 Dec)

> **New branch `fix/polish-076-fee-009` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. No local Playwright. No QA DB changes. Design tokens only. Read `docs/design.md` first. Open PRs #829/#830 touch the same dictionaries: if origin/qa moves, rebase, never merge. One dictionary file per commit.

## Decisions (chat, delegated by Hitesh 18 Dec; do not ask)
1. **Page titles (BUG-2609-076 part 1):** the brand is written "AforAudience". Root `<title>` default = "AforAudience — Where Art Finds Its Crowd"; page titles use the template "%s · AforAudience" without repeating the tagline. PWA manifest `name` "AforAudience", `short_name` "AforAudience". Grep for "A for Audience" in user-visible strings (titles, metadata, manifest, emails, dictionaries) and change to "AforAudience"; leave code comments, legal company names and URLs alone.
2. **/register "🔀 Try more" (part 2):** replace the emoji with an existing line icon (the app's icon set; theme colour), keep the label.
3. **Admin artists cards (part 3):** stat row uses a fixed grid so every card's stats sit on one aligned row (no wrap of "FEATURED PROGRESS").
4. **Event detail double primary (part 4):** hide the sticky bottom "Select tickets" bar while the in-page price card's "Select tickets" button is in view (IntersectionObserver; show again when it scrolls out).
5. **"You're one of N people supporting…" (part 5):** count distinct bookers (users), not seats.
6. **GEN-2609-009 booking-fee wording:** replace "Supports the artist ecosystem" (bookingFeeHint, bookingFeeHintCheckout, and `src/lib/email.ts` confirmation email) with "AforAudience platform fee" style wording that does not claim the money goes to artists, e.g. hint: "Platform fee — keeps AforAudience running. Artists pay 0% commission." Natural translations in all 11 other locales.

## Tests
- Self-test for any pure helper you extract (e.g. distinct-supporter count) that fails on origin/qa.
- e2e: assert document title on home + one event page; no "Supports the artist ecosystem" text on the seats page; sticky bar hidden while the in-page button is visible at 390 (extend existing event-detail / seats specs where possible). Update baselines only where the change shows; justify in the status file.
- If the dispatch is too big for 60 min, finish and push parts 1, 6, 5 first, then the rest, and list what is left.

## Finish
Status file: pushed head, before/after, files touched. Human check (Hitesh): browser tab / installed app name reads "AforAudience" once; seats page fee line wording; event page on a phone shows only one orange "Select tickets".
