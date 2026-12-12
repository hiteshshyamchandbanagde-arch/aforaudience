# CC dispatch: PR #811 header — bring back the red "A" (Hitesh, 12 Dec 16:31: "miss the red A")

> **Continue on `feat/header-lockup`** (`git fetch && git checkout feat/header-lockup && git reset --hard origin/feat/header-lockup && git merge --no-edit origin/qa`). Small chunks, `[wip]` on all but the last commit. 20-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only `e2e/new-logo-preview.spec.ts`.

## 0. Check real data first
Read `src/components/brand/BrandWordmark.tsx` and its uses (SiteNav, HomeHeader, MobileTopBar) and the lockup assertions in `e2e/new-logo-preview.spec.ts`.

## Change
- With the preview ON, the wordmark goes back to the **red first "A"** (`--afa-brand-mark`) + "forAudience" exactly as with the preview OFF. Keep everything else from #811: mark at 2.1em, header height unchanged, tagline out of the home header, phone < 360 px = mark only with sr-only wordmark.
- Simplest: `BrandWordmark` always renders the red-A version (keep the component; drop the plain variant).
- Update the spec: drop the "no separately coloured A" assertion; assert the red-A span is present with the preview ON and OFF. Re-generate the two header baselines (justify).

## Finish
Status file: pushed head, before/after spec. **Human check (Hitesh):** branch preview `?newlogo=1` header, desktop + phone.
