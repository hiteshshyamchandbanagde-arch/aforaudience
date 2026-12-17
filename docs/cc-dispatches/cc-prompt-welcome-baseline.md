# CC dispatch: refresh the stale "You're all set" screenshots (BUG-2612-002 follow-up)

> New branch **`test/welcome-all-set-baseline`** off `origin/qa`. 20-min limit. **Only these two files may change:** `e2e/signup-auto-signin.spec.ts-snapshots/signup-onboarding-all-set-390-mobile-chrome-linux.png` and `...-1440-chromium-desktop-linux.png`. No code, no spec, no threshold, no docs. One commit, no `[wip]`, push once. Commit nothing named cc-autopilot-status.md. Don't open a PR (chat does). Don't run the whole suite.

`e2e/signup-auto-signin.spec.ts:87` "[run C]" fails on both projects in run 49481410054 (PR #824): the card is 50 px taller than the baseline (226 -> 276). #824 doesn't touch that screen. Believed cause: #822 (BUG-2612-002) added `<NewLogoMark spot="welcome-done" />` to the card while its branch still had the new logo OFF by default; #816 made it the default; together on qa the logo shows and the 16 Oct baseline is out of date.

1. **Prove it first:** run only that test on unmodified `origin/qa`, both projects. It must fail the same way. Open expected, actual and diff and look at them.
2. **Refresh only if** the whole difference is the intended arch-A logo above the heading (Hitesh's decision, BUG-2612-002) and the push-down it causes: heading, text and button otherwise the same, logo centred, complete, not clipped or overlapping. If anything else changed, stop, change nothing, and describe it.
3. Update the two images with `--update-snapshots` for that test only, then run it twice more per project without the flag: all green.
4. Status file: before/after sizes, what you saw in the images, results, and confirm `git diff --stat` shows only the two PNGs.
