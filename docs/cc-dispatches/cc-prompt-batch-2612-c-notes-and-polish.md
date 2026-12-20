# CC dispatch C: rejected-note notice + admin toasts + register/profile polish (BUG-2612-023, 027) — 20 Dec

> **New branch `fix/bug-2612-023-note-reject-notice` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit; if not done, push a finished part and list what is left in the status file. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Do not change QA DB data. **No e2e runs** (chat runs the short PR run). Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. Design tokens only. One dictionary file per commit (all 12 locales for every new/changed string). Every fix gets a regression test per `docs/testing-rules.md` (self-test failing on origin/qa where logic is involved; e2e spec at 390 + 1440 for UI, written but **not run**). Decisions below are made (Hitesh + chat, 20 Dec) — do not ask.

## BUG-2612-023 (MED) — organiser is told when a special note is rejected
1. `src/app/api/admin/event-notes/route.ts` reject: send the organiser a push + in-app notification (and email via the existing mailer, respecting email suppression) **"Your note for {event} needs changes: {reason}"**, linking to the event's Edit page at the note field. Approve keeps its current behaviour.
2. Organiser event page (`src/app/dashboard/organiser/events/[id]/page.tsx`): when the note is REJECTED, a banner **"Special note rejected · Reason: {reason}"** with an **Edit note** link (today the reason shows only inside Edit Event, `edit/page.tsx:873`).
3. Admin toasts: reject → **"Rejected. The organiser has been notified."**; approve → event live: "Approved — now visible on the event page"; not live: **"Approved — it will show on the event page once the event is live."**
Self-test for the message builder + toast picker; spec for the banner.

## BUG-2612-027 (LOW) — overlaps and hints
- Chat FAB (`.afa-support-chat-btn`) hidden on /register, /login, /verify-phone and the welcome sequence; on Profile, the page gets bottom space so the FAB never covers a field (check at 390).
- /register username placeholder fits at 390 (shorter text, e.g. "e.g. hitesh_21"), all locales.
- `<html lang>` matches the UI locale on every page incl. the welcome screen, so Chrome stops offering "Translate English → Hindi" on English pages. Find why it is wrong there; spec asserts `html[lang]` for en + one other locale.

## Finish
Status file: head, tests before/after, files. **Human check (Hitesh):** admin rejects a note → organiser phone gets the push, event page shows the banner; /register on phone: no chat button over the form, placeholder not cut; no translate prompt on the welcome screen.
