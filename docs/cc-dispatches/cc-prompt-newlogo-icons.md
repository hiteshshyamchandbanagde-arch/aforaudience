# CC dispatch: new-logo favicon + app icons (preview `?newlogo=1` only)

> **New branch `feat/newlogo-icons` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 40-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch (`npx tsx scripts/<name>.test.ts`) + `npx tsc --noEmit`. No Playwright run locally.

## Facts
- Source art (approved by Hitesh 13 Dec, Gemini "small mark"): `docs/brand/small-mark-source.png`, 2048×2048 RGBA, background already transparent. Colours: gold ≈ #C9973A, red ≈ #C4481E, cream ≈ #F5EADB. The thin gaps between parts are transparent — keep them transparent so the tile colour shows through.
- **Red "A" / brand rule: do not recolour, redraw or crop into the mark.** Only scale and place it.
- Current default icons (Spotlight & Crowd) come from `scripts/gen-pwa-icons.py` → `public/icon-*.png`, `public/apple-touch-icon.png`, `public/favicon-*.png`, `src/app/favicon.ico`. **Do not change any of these files** — the new logo is preview-only.
- Preview flag: `?newlogo=1` / cookie `afa_newlogo=1` (`src/lib/new-logo-preview.ts`); `src/app/layout.tsx` already reads it in inline scripts (~line 412, ~480).

## Do
1. **Generate** (new script `scripts/gen-newlogo-icons.py`, Pillow, Lanczos downsample from the 2048 source) into `public/brand/newmark/`:
   - tile = rounded square `#0A0A0A`, corner radius 22% of size; mark centred, mark bbox = 78% of tile (any-purpose) and 60% (maskable, inside the 80% safe zone, tile **full-bleed square, no rounding** for maskable).
   - `favicon-16.png`, `favicon-32.png`, `favicon.ico` (16+32), `apple-touch-icon.png` (180, full-bleed square, no rounding — iOS rounds it), `icon-192.png`, `icon-512.png`, `icon-maskable-192.png`, `icon-maskable-512.png`, `splash-mark-512.png` (mark only, transparent, no tile — for the future Android splash).
   - For 16/32 only: after downsampling, apply a light unsharp mask so the gold arch stays crisp; don't alter colours.
2. **Preview swap (web, client-side, no dynamic layout):** extend the existing inline new-logo script in `layout.tsx` so when preview is ON it rewrites the `href` of `link[rel~="icon"]` (all sizes) and `link[rel="apple-touch-icon"]` to the `/brand/newmark/` files. OFF → untouched. Do not make the root layout read cookies on the server (keeps it static/cached).
3. **Manifest / installed app / native Android:** leave unchanged (manifest fetches don't carry the preview cookie; native `android/` res needs an APK release). Note in status: switching those happens in the "make new logo default" ticket, using the files from step 1.
4. **Tests (T1):**
   - Self-test `scripts/newlogo-icons.test.ts`: every file in step 1 exists with the exact pixel size; tile corner pixel of `icon-512.png` is transparent and centre-edge pixel is `#0A0A0A`; maskable corners are `#0A0A0A` (opaque); `favicon.ico` holds 16 and 32; old `public/icon-512x512.png` and `public/favicon-32x32.png` byte-hashes unchanged vs `origin/qa`.
   - e2e spec `e2e/newlogo-icons.spec.ts` (390 + 1440): with `?newlogo=1` every icon/apple-touch link href points under `/brand/newmark/` and each URL returns 200 image/png (or ico); with `?newlogo=0` hrefs are the old ones. No screenshot baseline needed.
   - Show the self-test fails on `origin/qa` (files missing) and passes on the branch.
5. Doc: one line in `docs/design.md` brand section — new-logo icon set location + "preview-only until default".

## Finish
Status file: pushed head, files generated, before/after self-test, CI to watch. PR label: **`e2e:preview-only`**.
**Human check (Hitesh):** on qa preview with `?newlogo=1` — browser-tab icon in Chrome (desktop + Android); open `/brand/newmark/icon-512.png` and `/brand/newmark/icon-maskable-512.png` on phone to judge the home-screen look.
