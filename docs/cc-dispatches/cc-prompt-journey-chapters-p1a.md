# CC dispatch: "My Journey" guided chapters — P1a (English, behind admin switch OFF)

> **New branch `feat/journey-chapters` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit`. No local Playwright. **English dictionary only** in this run (other 11 locales = P1b). Ticket GEN-2612-002. Design: project doc `claude/feature-artist-biography.md` §3–4 (chat has it; the essentials are below).

## DB: ALREADY APPLIED ON QA by chat (do not run it, and do not run `prisma migrate dev`)
Commit this exact SQL as `prisma/migrations/20261213120000_artist_journey_chapters/migration.sql` and mirror it in `schema.prisma` (Artist + PlatformSettings). No new table → no RLS change. First commit = schema + migration only, then `prisma generate` + tsc green.
```sql
ALTER TABLE "Artist"
  ADD COLUMN "journeyChapters" JSONB,
  ADD COLUMN "journeyLanguage" TEXT,
  ADD COLUMN "journeyVisibility" TEXT NOT NULL DEFAULT 'PUBLIC',
  ADD COLUMN "journeyPublishedAt" TIMESTAMP(3),
  ADD COLUMN "journeyUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "journeyTermsVersion" TEXT;
ALTER TABLE "PlatformSettings"
  ADD COLUMN "journeyChaptersEnabled" BOOLEAN NOT NULL DEFAULT false;
```

## Facts
- `Artist` already has free-text `journey` and `fullBiography` (23 Jul), shown on `src/app/dashboard/artist/edit/page.tsx` and the public profile `src/app/(public)/artists/[id]/ArtistProfileClientPage.tsx` (~L657). 0/103 QA artists filled them. **Do not drop or rename them.**
- Admin switches pattern: `PlatformSettings` booleans read via `src/lib/platform-settings.ts` (see `smsOtpEnabled`), toggled in `src/app/dashboard/admin/settings/page.tsx`.

## Do
1. **Pure module `src/lib/journey-chapters.ts`** (no Prisma): `JOURNEY_CHAPTERS` = ordered keys `roots, spark, firstStage, struggle, breakthrough, today, next`; per chapter: `minWords 0`, `maxWords 800`; `JOURNEY_TERMS_VERSION = "2026-12-13-display-v1"`; `normaliseChapters(input)` → keeps only known keys, trims, strips HTML/tags, caps each at 800 words (reject over-limit with a field error, don't silently cut); `journeyWordCount`, `readingMinutes` (200 wpm, min 1); `isPublishable` (≥2 chapters with ≥50 words each). Unit self-test `scripts/journey-chapters.test.ts`.
2. **Admin switch** `journeyChaptersEnabled` (label "My Journey chapters (artist profiles)", default OFF) in platform-settings + admin settings page, same pattern as the other switches. ADMIN does NOT bypass for display — OFF = old behaviour for everyone.
3. **API** `src/app/api/artists/me/route.ts`: accept `journeyChapters`, `journeyVisibility` (`PUBLIC` | `PRIVATE`), `publish: boolean` only when the switch is ON (OFF → 400 `JOURNEY_DISABLED`). On save: validate with `normaliseChapters`, set `journeyUpdatedAt`; on publish: require `isPublishable`, set `journeyPublishedAt` (first time only) + `journeyTermsVersion`. Unpublish = visibility PRIVATE.
4. **Artist edit page** (switch ON): replace the single "Journey" textarea with a "My Journey" section: 7 chapter cards, each with title, one-line prompt, textarea, live word count `n / 800`; Save draft; Publish (disabled until publishable) with a plain checkbox *"I agree AforAudience may show my journey on my profile and in AforAudience promotions. This is my own story and my own writing."* (required to publish); visibility toggle Public/Private. If the artist has old `journey` text and no chapters, prefill it into **Today** once (not saved until they press Save). Switch OFF → page unchanged.
5. **Public profile** (switch ON and visibility PUBLIC and published): a "My Journey" section replacing the old "Journey" row — chapter titles as headings, text, total reading time ("6 min read"). Empty chapters hidden. Switch OFF → unchanged. `fullBiography` row unchanged in both cases.
6. **English copy** (`src/lib/i18n/dictionaries/en.ts`; other locales fall back to English for now):
   - roots — "Roots" — "Where do you come from? Family, town, the world you grew up in."
   - spark — "The spark" — "When did you first know this was your thing?"
   - firstStage — "First stage" — "Your first time in front of an audience. What happened?"
   - struggle — "The struggle" — "What nearly made you stop?"
   - breakthrough — "Breakthrough" — "The moment it turned."
   - today — "Today" — "Who are you on stage now?"
   - next — "Next" — "What's the dream?"
7. **Tests (T1):** self-test above (fails on origin/qa: module missing); API route test for 400 when OFF, over-limit rejection, publish requires checkbox + publishable; e2e `e2e/journey-chapters.spec.ts` (390 + 1440) using the Hrithik artist persona: switch ON via the e2e DB helper and **restore OFF in teardown** (T6) — write 2 chapters, publish, see them on the public profile with reading time; switch OFF → old view. No screenshot baselines in this run.
8. Doc: `docs/design.md` short entry (My Journey P1a, switch name, terms version).

## Not in this run
Other 11 locales (P1b) · inspiration-consent checkbox (waits for lawyer wording) · award · photos per chapter · voice input.

## Finish
Status file: pushed head, before/after self-tests, files touched. Human check (Hitesh, QA, after chat turns the switch ON on QA): as Hrithik, write and publish 2 chapters on phone; read the public profile.
