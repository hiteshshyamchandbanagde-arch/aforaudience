# CC dispatch: 22 Dec (day) — G6 new pages (GEN-2612-009 FAQ · GEN-2612-010 venue rates for organisers · GEN-2612-013 install + notifications prompt)

> **Normal rules.** Create branch **`feat/g6-pages-1222`** off current `origin/qa`. Each ticket = its own commit(s); locale dictionaries + `e2e/impact-map.json` LAST, one dictionary per commit, all 12 locales. Every commit except the last ends `[wip]`; push after every commit. **75-min limit**; do tickets IN ORDER, push finished ones, say what is left. **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*`. No DB migrations. No QA data changes. No CI e2e runs.** Specs 390 + 1440. Self-tests + tsc + build green before the last push. Design tokens only. Copy is APPROVED — use it verbatim (English); translate for other locales. T1 tests.
> Feature flags: use `src/lib/feature-flags.ts` (`isFlagOn`, server env `FLAG_<NAME>`, default OFF): `FLAG_FAQ` and `FLAG_INSTALL_PROMPT`. Venue rates (GEN-010) ships ON (no flag).

## 1. GEN-2612-009 — FAQ / help page (flag FAQ)
Copy + placement + anchors: **`docs/copy/faq-v1.md`** (approved 22 Dec). Route `/help` (+ `/faq` redirect). Accordion per question, section anchors, deep-link opens the right section. Entry points per the doc (footer, Profile row, chat widget quick link, sign-in "Trouble signing in?", booking/request forms "Cancellation & payment rules") — all hidden while the flag is OFF (route returns 404 when OFF). Resolve the [?] fact checks in the doc and report them (commission rates: report only, change nothing). Spec (flag ON via test env on preview is not possible → unit/self-test the content model + a spec that runs when `FLAG_FAQ` is on and otherwise asserts /help is 404 — no skip).

## 2. GEN-2612-010 — venue page: rental rates for organisers only + "Request this venue" (ships ON)
Public venue page: approved organisers, the venue's owner and admins see rental terms — HOURLY "From ₹2,000/hr", DAILY "From ₹X/day", FLEXIBLE "Rate on request" — never an exact quote (exact price only in the request flow for chosen date/hours), plus a **"Request this venue"** button → event create with this venue preselected. Everyone else sees instead (APPROVED copy, Hitesh 22 Dec):
- logged out / audience: **"Planning a show here? Rental rates are shared with organisers on AforAudience."** + link **"Become an organiser"** (logged out → sign in first, then the organiser application).
- pending organiser: **"Rates will appear here once your organiser account is approved."**
Rates must not leak in the page HTML/JSON for non-organisers (server-side gate). Also "1 SECTIONS" → correct plural. Self-test the `canSeeVenueRates(user, venue)` gate; specs: audience sees note (no ₹ in DOM), organiser sees rate + button preselects venue.

## 3. GEN-2612-013 — install + notifications prompt after sign-in (flag INSTALL_PROMPT; decided: for EVERYONE)
After sign-in, if not running as installed app (display-mode standalone false):
- iPhone/iPad Safari: sheet with Add-to-Home-Screen steps (Share → Add to Home Screen → open from icon → Allow), "How?" → /help#alerts.
- Android/Chrome with `beforeinstallprompt`: one-tap **Install**.
- Then (installed, or desktop) if `Notification.permission === 'default'`: "Allow notifications" button → existing subscribe flow (BUG-2612-048 relink).
Dismiss = "Not now" (remember 7 days in localStorage, wrapped in try/catch); never shown while permission is granted + installed. Self-test the pure `promptStep(env)` decision (iOS/Android/desktop × installed × permission × dismissed). Spec with flag-off path (prompt never renders) + unit coverage for the rest.

## Finish
Status file: head; [?] fact-check results; per ticket: files, tests; tsc/build; **What this touches.** **Human check (Hitesh, after flags ON on QA):** /help reads right + links open the right section; venue page as audience vs organiser; install prompt on Android (Install) and the iPhone steps sheet (if anyone has an iPhone).
