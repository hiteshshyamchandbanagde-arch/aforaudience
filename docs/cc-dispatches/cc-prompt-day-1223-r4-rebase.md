# CC dispatch: 23 Dec — R4 rebase onto qa (PR #857 conflicts after S1 #855 / S2 #856)

> Branch **`feat/r4-artist-razorpay-1222`** (PR #857, draft). Rebase onto current `origin/qa` (or merge qa in if rebase is messy), resolve conflicts keeping BOTH sides (S1 renamed Account settings headings + added Public profile / Payments sub-headings; S2 changed Razorpay prefill; R4 adds the artist Connect card under Payments and artist Pay online). Locale files: keep all keys from both. **45-min limit.** Push with `--force-with-lease`; last commit no `[wip]`. No workflow edits, no QA data, no CI e2e runs. Run tsc + build + self-tests + locally only `e2e/artist-online-pay.spec.ts` and the S1 settings-heading spec.
> Finish: status file with conflicts resolved and local results.
