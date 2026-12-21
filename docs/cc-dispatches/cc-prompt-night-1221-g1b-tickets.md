# CC dispatch: NIGHT 21 Dec — G1b (BUG-2612-028 Devanagari PDF/email · BUG-2612-051 new logo on posters/PDF · GEN-2612-016 You're-going seat copy · BUG-2612-029 companion tagging reachability)

> **Night-run exception (TONIGHT ONLY).** Work on the existing integration branch **`night/2026-12-21`** (check out from origin; `git rebase origin/qa` if qa moved; never merge). Each ticket = its own commit(s); locale dictionaries and `e2e/impact-map.json` LAST, one dictionary per commit, all 12 locales. Every commit except the last ends `[wip]`; push after every commit. **90-min limit**; do the tickets IN THIS ORDER and push finished ones; say what is left. **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*`. NO DB migrations / schema changes** (anything needing one → CUT, listed). **No QA data changes. No e2e runs** (write specs, don't run). Unit self-tests + `npx tsc --noEmit` + `npm run build` green before the last push. Design tokens only. Decisions made; do not ask. T1 regression tests failing on origin/qa.

## 1. BUG-2612-028 (HIGH) — ticket PDF + email fail on any non-Latin text
QA booking `cmxwvxpht000002mminn14ny6` (venue address in Devanagari): `GET /api/bookings/[id]/ticket` → pdf-lib `WinAnsi cannot encode "न" (0x0928)` (StandardFonts) → raw JSON `{"error":"Failed to generate ticket"}` page; at booking `[deliverTicket] Failure … PDF generation failed` → **email not sent** while the success screen says "We've also emailed the ticket".
Fix:
- Embed Unicode fonts for ALL PDF text: `@pdf-lib/fontkit` + Noto Sans and Noto Sans Devanagari (add the .ttf files under a server-only fonts dir, subset: true). Pick the font per text run (Devanagari range U+0900–U+097F → Devanagari font, else Noto Sans); helper + self-test. Marathi/Hindi titles, names, venue names, addresses must render.
- Grep EVERY other PDF/image generator (invoices, receipts, posters, certificates…) for `StandardFonts` / WinAnsi and fix the same way; list them.
- Email fallback: if the PDF still fails, send the ticket email WITHOUT the attachment (QR + ticket link) and log it. `Booking.deliveredAt` (exists) is set only when the email really went; the success screen claims "emailed" only when it did (otherwise "We'll email your ticket shortly — it's always in My Tickets").
- Ticket download error → friendly page with Retry + link to My Tickets, never raw JSON.
- Regression self-test: generate a ticket PDF with a Devanagari venue/title/name → no throw, non-empty bytes.

## 2. BUG-2612-051 (MED) — share posters + PDFs still use the OLD logo
Find the current logo asset (the one the app header uses since the new-logo default) and use it in every poster / share image / PDF generator that still loads the old one. Grep for the old asset path(s); list replaced sites. Also confirm poster Devanagari text renders (same font fix if posters use their own renderer).

## 3. GEN-2612-016 (approved by Hitesh) — "You're going" screen: count seats, honest copy, Share
Today: "You're one of 1 people supporting … every seat helps decide if this show happens" — misleading (no minimum-audience rule exists), bad grammar, counts bookings not seats. New (en.ts `contributionLine` / `contributionLineAtEvent` + all locales): headline **"You're in – {seats} seat(s)"** (plural-correct); line: first booking for the event → "You're the first to book for {event}."; else "{totalSeats} seats booked so far for {event}."; then "{left} seats left — bring more friends." (omit when unlimited) + a **Share** button (Web Share API, copy-link fallback; reuse any existing share helper). Remove the "helps decide if this show happens" claim everywhere it appears. Self-test the copy chooser (1 vs many seats, first vs not, left/unlimited).

## 4. BUG-2612-029 (HIGH, approved — reachability, NOT a new feature) — Companion Tagging unreachable
Tagging (CompanionTag model, consent, per-companion check-in `api/events/[id]/checkin/companion`, companion ratings) exists only on `/checkout/[bookingId]` (online payment), which is "coming soon" → QA CompanionTag has 0 rows. Make it reachable for pay-at-entry and free bookings, reusing the existing component + APIs:
- You're-going screen, when the booking has ≥2 seats: "Who's coming with you?" — tag AFA accounts, up to seats − 1, skippable, same consent flow as checkout.
- My Tickets card for a booking with ≥2 seats and free tag slots: "Tag friends" opens the same UI.
- Non-users: if the existing flow already has an invite link, show it; if it needs new schema, CUT that part only.
Spec: pay-at-entry booking with 3 seats → You're-going shows the tag step → tag a throwaway user → My Tickets shows the tagged name (T6 cleanup).

## Finish
Status file: head; CUT items; per ticket: root cause, files, tests + fail-on-qa evidence; list of PDF/poster generators touched; tsc/build; **What this touches** (files, pages, APIs, email path, risks). **Human check (Hitesh, phone):** book Poonam's Hindi-address event → ticket email arrives with PDF, Hindi renders; poster share shows the new logo + clean Devanagari; You're-going for 3 seats reads right + Share works; tag a friend from You're-going and My Tickets.
