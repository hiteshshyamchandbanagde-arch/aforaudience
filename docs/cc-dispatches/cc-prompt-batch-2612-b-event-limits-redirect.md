# CC dispatch B: event create limits + where you land after saving (BUG-2612-020, 022) — 20 Dec

> **New branch `fix/bug-2612-020-event-limits` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit; if not done, push a finished part and list what is left in the status file. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Do not change QA DB data. **No e2e runs** (chat runs the short PR run). Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. Design tokens only. One dictionary file per commit (all 12 locales for every new/changed string). Every fix gets a regression test per `docs/testing-rules.md` (self-test failing on origin/qa where logic is involved; e2e spec at 390 + 1440 for UI, written but **not run**). Decisions below are made (Hitesh + chat, 20 Dec) — do not ask.

## BUG-2612-020 (MED) — limits on create **and** edit (client + server)
Shared pure validator `src/lib/event-limits.ts` used by `POST /api/events`, the event PATCH/PUT route and the create/edit forms, with self-tests:
- **Seats ≤ venue capacity** when a venue is chosen (VenueBooking/venue capacity; for seat-mapped venues the seat map total). Error: **"This venue holds {capacity}. Lower total seats to {capacity} or fewer."** (Saved test event had 100 seats at an 80-cap venue and 100000 seats.)
- Without a venue: total seats 1–10,000.
- Ticket price / tier price: ₹0–₹50,000 per ticket (free events 0). Error: "Ticket price can be at most ₹50,000." Buy-in and max-per-booking keep their current rules.
- Server returns 400 with `code` per rule; form shows the error inline at the field.
Do not touch existing QA events.

## BUG-2612-022 (MED) — landing after save
After **Create event** submit → the new event's organiser page `/dashboard/organiser/events/{id}` (toast stays). After **Edit event** save → the same event page. Never the public home page. Find where the redirect to `/` happens (create/edit pages, or a shared submit helper / middleware redirect). Spec at 390 + 1440.

## Finish
Status file: head, tests before/after, files. **Human check (Hitesh):** create event with 100 seats at Bandra (cap 80) → inline error; ₹13,00,000 ticket → error; save a valid edit → you stay on that event's page.
