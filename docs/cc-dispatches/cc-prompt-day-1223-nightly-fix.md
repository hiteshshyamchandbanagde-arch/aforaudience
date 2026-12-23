# CC dispatch: 23 Dec — fix nightly full e2e red (run 51202822333): flag-aware specs + real i18n gaps + shard timeouts

> Create branch **`fix/nightly-1223`** off current `origin/qa` (after R4 rebase is pushed; do not touch R4 branch). Small commits, last no `[wip]`. **90-min limit.** No workflow edits (note needed workflow changes in the status file for chat). No QA data changes. No CI e2e runs. **No skip/only, no loosening asserts** (docs/testing-rules.md). Locally run only touched specs.

Context: the nightly runs against **QA**, where Hitesh switched flags **ON** on 22 Dec for phone testing (FLAG_RAZORPAY_CONNECT, FLAG_FAQ, FLAG_INSTALL_PROMPT, FLAG_CANCEL_EVENT, FLAG_AUDIENCE_UPI) and they stay ON. Previews run with flags OFF. Failing specs (desktop + mobile):
- **Flag specs written for OFF only:** `audience-upi-flag.spec.ts` (:39, :48), `organiser-razorpay-connect.spec.ts` (:42, :51), `razorpay-oauth-payments.spec.ts` (:38), `venue-online-pay.spec.ts`. Make them **flag-aware**: read `/api/flags` (or the env the app uses) at test start and assert the OFF behaviour when OFF and the ON behaviour when ON (each branch a real assertion). Same pattern for any other flag-only spec.
- **Probably flag side effects (verify each, then make flag-aware or fix product):** `footer-legal.spec.ts:26` (FAQ link?), `homepage-hindi.spec.ts:53`, `profile-hub.mobile.spec.ts:26`, `new-logo-preview.spec.ts`, `pay-at-entry-picker.spec.ts:72`, `pay-at-entry.spec.ts:33` (picker with Online/UPI options shown?), install-prompt overlay covering elements?
- **Likely REAL i18n gaps (fix product, keep the assert):** `dashboard-i18n-organiser.spec.ts:241/:260` Create/Edit Event in hi+mr "no English UI strings"; `dashboard-i18n-venue.spec.ts:378` Edit Your Profile in hi+mr. New payment-picker / Payments / Razorpay / UPI strings (R1–R4, H3, S1) not translated or hard-coded English. Translate in all 12 locales.
- **Check:** `launch-waves-states.spec.ts:102` [S1b-b2] W2 stale page friendly line — flake or real?
- **Shard timeouts:** 2 nightly shards hit their 15-min step limit (and PR #855 Tier 1 shard 1 hit it on its last test). Report per-shard durations and propose (for chat to apply) either 8 shards or a 20-min step limit in e2e.yml / e2e-preview.yml.

Finish: status file — per failing spec: cause (flag / i18n / flake / other) and fix; files; local results; workflow change proposal.
