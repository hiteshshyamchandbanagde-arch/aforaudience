# CC dispatch: artist Edit Profile + My Journey fixes (BUG-2612-013, 014, 015, 016)

> New branch **`fix/journey-editor`** off `origin/qa`. 45-min limit. Small edits, commit + push after each; every commit except the last ends with `[wip]`. **Commit nothing named cc-autopilot-status.md. Don't edit `.github/workflows/*` or `e2e/impact-map.json`.** Follow `docs/testing-rules.md`. No PR (chat opens it). Run only the specs you touch, not the whole suite. No DB migration.

From Hitesh's phone test on QA (15 Dec, Hrithik, 390 px). Check each claim in the real code first; say so if it's wrong. If time runs out, finish 013-015 and report the rest.

## BUG-2612-013: white cards with near-invisible text
`src/app/dashboard/artist/edit/page.tsx:321` (`data-afa-tour`) and `src/app/dashboard/artist/corporate-inquiries/page.tsx:117` hard-code `background: 'white'` under light text. Use the same surface token as the neighbouring cards. Check everything inside them (inputs, dashed Add button, errors) in the filled state too. Look at the other two `white` hits in `organiser/events/[id]/edit/page.tsx` (945, 1002, dropdowns) and fix them only if their text is unreadable.

## BUG-2612-014: `outline` button near-invisible on dark
Variant `outline` is `--afa-on-fill-solid` text and border, for use on the orange fill. "Save draft" uses it on a dark card. **Don't change the variant** (NotificationOptIn and LogoIntro rely on it). Switch dark-surface uses to the existing `outline-neutral`. Audit every other `variant="outline"`: DirectPayBookings, PerformanceDirectPay, DirectPayUpiSetting, venue-requests, venue/bookings. Change only those whose computed text contrast on their real background is under 4.5:1; list each with before/after ratios.

## BUG-2612-015: "Save Profile" loses My Journey text
`save()` on the edit page doesn't send the chapters and then redirects, so unsaved typing is lost. When chapters or visibility differ from what was last saved, Save Profile must save them too, under the same rules as the editor's own save (never publishes, never ticks the agreement). If that fails or a chapter is over the limit: show the error, stay on the page, keep the text. If nothing changed in the journey, send nothing for it. Switch OFF: behaviour unchanged.

## BUG-2612-016: clearer after publishing
When `journeyPublishedAt` is set and visibility is Public:
- the save button reads "Save changes" (it updates the live profile), not "Save draft";
- the agreement checkbox and Publish button are hidden, as it's already published and agreed. They must still show whenever `planJourneyPatch` would require them (never published, or the stored terms version isn't the current one). **Server rules stay unchanged.** If Private -> Public needs Publish on the server, keep it visible there.
- The counter says "{n} / {max} words". Keep copy where the other journey strings live; follow the existing locale pattern.

## Tests
Regression test per ticket, failing on `origin/qa` and passing on the branch: contrast of the Tour card text and of Save draft (>= 4.5:1) at 390 and 1440; type a chapter, press Save Profile, reload, text is there; failed save keeps the page and text; published state shows "Save changes" and no checkbox. Update `e2e/journey-chapters.spec.ts` only where copy changed ("60 / 800") and justify it. Tests restore Hrithik's row and the switch (keep the existing lock + restore pattern; the switch is ON on QA and must stay ON). tsc, eslint, token checker, unit tests green. Short `docs/design.md` entry.

## Status file
Per ticket: cause, fix, tests before/after; the contrast table; anything not done; Human check list.
