# CC dispatch: GEN-2612-004, ask new users their role (18 Dec)

> **New branch `feat/gen-2612-004-signup-role` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. No local Playwright. Do not change QA DB data. Design tokens only. Read `docs/design.md` first. If origin/qa moves (PR #829 touches the same dictionaries), rebase, never merge.

## Problem (Hitesh QA 13–14 Dec)
Sign-up from plain `/register` (no `?role=`) leaves `intendedRole` null, so `src/components/WelcomeSequence.tsx` ends on "Start browsing events" and never asks whether the person is an artist, organiser or venue owner. Partners are silently treated as audience. Also, on `/profile`, tapping the Organiser card's Apply with an empty organisation name shows the error as a banner at the top of the page, far from the field.

## Decisions (chat, delegated by Hitesh 18 Dec; do not ask)
1. **"What brings you here?" choice** in WelcomeSequence, shown only when `intendedRole` is null, on the final screen (step 4) above the CTA. Four options: "Find and book shows" (audience), "I perform" (artist), "I organise shows" (organiser), "I run a venue" (venue). One tap selects (radio-style cards, 44px min targets, existing card styles). Default: none selected; the CTA then stays "Start browsing events" → `/events` exactly as today.
2. Choosing artist/organiser/venue saves `intendedRole` on the user (reuse the existing write path: find where `intendedRole` is stored at registration and where `onboardedAt` is set on finish; extend that endpoint, no new table, no migration) and the CTA becomes the existing `step4RoleCtaTemplate` → `/profile?role=X`. Choosing audience keeps `/events`. Refresh the session (`update()`) so `intendedRole` is current.
3. Users who arrived with `?role=` never see the question (unchanged path).
4. Welcome step-1 sub-text: if it only speaks to audience, make it neutral ("Live shows, artists, organisers and venues in one place" or similar); keep the heading.
5. **/profile Organiser Apply with empty org name:** show the error inline under the org-name field, focus and scroll to that field; remove the top banner for this case only.
6. Out of scope (later): home hero partner buttons, poster "Lineup coming soon".

## Build
1. Pure helper (e.g. `src/lib/welcome-role.ts`): `welcomeFinalCta(intendedRole | null, chosen | null) → { href, kind }`. Self-test `scripts/welcome-role.test.ts` (fails on origin/qa: helper absent): null+null → /events; null+'venue' → /profile?role=venue; 'artist'+anything → /profile?role=artist; invalid strings → /events.
2. API change + server-side validation (only artist|organiser|venue|null accepted).
3. WelcomeSequence UI.
4. Profile inline error.
5. i18n: new keys in en + all 11 other dictionaries, natural wording, one file per commit.
6. e2e: extend `e2e/welcome-brand.spec.ts` (or a new `e2e/welcome-role.spec.ts`) at 390 + 1440: plain /register account sees the question; picking "I run a venue" makes the CTA go to /profile?role=venue; `?role=artist` account does not see it. Profile: empty org name → inline error visible next to the field. Update welcome baselines only where the new block appears; justify in status file. Clean up any account the test creates (existing helpers).

## Finish
Status file: pushed head, before/after, files touched, any changed test justified. Human check (Hitesh): sign up on QA without a role link → question appears; pick "I run a venue" → lands on the venue owner application.
