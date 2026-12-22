# CC dispatch: 22 Dec — H5 home hero empty space (BUG-2612-058) + Profile Quick Links (BUG-2612-059)

> **Normal rules.** Create branch **`fix/h5-home-quicklinks-1222`** off current `origin/qa`. One commit per ticket; last commit no `[wip]`; push after each. **45-min limit. Commit nothing named cc-autopilot-status.md. No workflow edits, no migrations, no QA data changes. No CI e2e runs.** Specs 390 + 1440. Self-tests + tsc + build green. T1 regression tests failing on origin/qa.

## BUG-2612-058 (MED) — home hero: big empty black block on phone, stays empty
Hitesh's phone (QA, signed in as organiser, 22 Dec): between the header and "LIVE, RIGHT NOW — N CITIES AND COUNTING" there is a ~half-screen black block that never fills; then "The room is the medium." hero. Find what is meant to render there (hero image/video, intro/logo animation, a canvas, a lazy component, a photo duotone that fails to load, a min-height reserved for media) and why it's blank at 390 (asset 404, autoplay video blocked on mobile, IntersectionObserver never firing, reduced-motion path rendering nothing, flag-gated content). Fix: render the intended media on phones, or if it can't show (blocked/failed/reduced motion), collapse the space — never leave an empty block. Check signed-out and signed-in. Spec 390: no element taller than 120 px between header and the "LIVE, RIGHT NOW" line that has no visible content (assert the live line is within the first ~45% of the viewport, or the media element has loaded/visible). Report the cause.

## BUG-2612-059 (LOW) — Profile Quick Links duplicate the bottom bar
Decided Hitesh 22 Dec: on /profile, partners' Quick Links show **only Saved** (plus **Help & FAQ** when `isFlagOn('FAQ')`). Remove Dashboard and Messages rows there (they're in the partner bottom bar since BUG-2612-033). Audience Profile unchanged. Update `e2e/partner-dashboard-tab.spec.ts` only if it asserted those rows (justify). Spec: partner /profile Quick Links = Saved only (flag off).

Status file: head; causes; files; tests.
