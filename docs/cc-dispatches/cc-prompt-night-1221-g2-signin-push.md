# CC dispatch: NIGHT 21 Dec — G2 sign-in & notifications (BUG-2612-045 · BUG-2612-048 · GEN-2612-015 · GEN-2612-020 · GEN-2612-021 · GEN-2612-012)

> **Night-run exception (TONIGHT ONLY).** Work on the existing integration branch **`night/2026-12-21`** (check out from origin; `git rebase origin/qa` if qa moved; never merge). Each ticket = its own commit(s); locale dictionaries and `e2e/impact-map.json` LAST, one dictionary per commit, all 12 locales. Every commit except the last ends `[wip]`; push after every commit. **75-min limit**; do the tickets IN THIS ORDER, push finished ones, say what is left. **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*`. NO DB migrations / schema changes** (anything needing one → CUT, listed). **No QA data changes. No e2e runs** (write specs, don't run). Unit self-tests + `npx tsc --noEmit` + `npm run build` green before the last push. Decisions made; do not ask. T1 regression tests failing on origin/qa.

## 1. BUG-2612-048 (HIGH) — push subscription stays with the previous user
On one phone, after sign-out / switching account, pushes for the new user don't arrive (Mausami approved on Nord 2T, no push) — the device's PushSubscription row stays linked to the old user. Fix: on sign-out, delete this device's subscription server-side (by endpoint) before the session ends; on sign-in (and on app load when signed in and `Notification.permission === 'granted'`), re-register: upsert by endpoint and **move** it to the current user (endpoint unique → reassign userId). Self-test the pure "who owns this endpoint now" decision; spec: user A subscribes (mock endpoint) → sign out → user B signs in → row belongs to B, A has none for that endpoint.

## 2. BUG-2612-045 (HIGH) — sign-out doesn't end the session in the installed PWA
Sign-out in the installed PWA left the Chrome tab signed in (/profile showed Vinayak); /register showed a SIGN OUT header. Sign-out in a Chrome tab works. Fix: sign-out must clear the server session/cookie for the whole origin (not just client state) and the service worker must not serve cached authenticated HTML/API responses (`/profile`, `/api/auth/session`, `/register` etc. → network-only, `Cache-Control: no-store`); after sign-out hard-navigate (not client router) to `/`. Also: a stale session must never render /register with a SIGN OUT header — /register redirects signed-in users and shows the logged-out header otherwise. Spec: sign in → sign out → `/api/auth/session` returns no user and `/profile` redirects to sign-in, with the SW active.

## 3. GEN-2612-015 (approved) — event note pushes
Organiser push on note APPROVE (mirror the existing reject push: title "Note approved", body names the event, tap → event edit/page); admin push on every NEW pending note ("New note to review on '<event>' by <organiser>", tap → admin notes queue); organiser event page shows "Note approved" status when approved (reject banner exists). Self-test the payload builders.

## 4. GEN-2612-021 — organiser push when an audience member cancels
"<Name> cancelled 2 seats for <event> (<date>). <left> seats left." Tap → event Sales/attendees. Reuse push helper; never fail the cancel if push fails.

## 5. GEN-2612-020 — push wording always names the person, event and amount
Audit every push payload (grep the push send helper's callers); vague ones (e.g. "First ticket sold") must say who/what/how much: "Atul booked 2 seats for Radhe Open Mic Jan (₹198 at entry)". Amounts with Indian commas (existing formatter). List every payload changed. Self-tests for the builders touched.

## 6. GEN-2612-012 (LOW) — log push delivery results
`src/lib/push.ts`: one structured log line per send — label, recipients, sent count, failures (status codes), removed dead subscriptions — so chat can prove server-side delivery from Vercel logs. No PII beyond user ids.

## Finish
Status file: head; CUT items; per ticket: files, tests + fail-on-qa evidence; list of push payloads changed; tsc/build; **What this touches** (auth/session, service worker caching, push). **Human check (Hitesh, phones):** sign out in the installed app → Chrome tab also signed out; switch account on Nord 2T → new user's push arrives; note approve → organiser push; new note → admin push; audience cancel → organiser push with name + seats.
