# CC dispatch: 22 Dec (day) — H2 venue owner sets the payment deadline (GEN-2612-023) — SCHEMA

> **Normal rules.** Create branch **`feat/h2-owner-deadline-1222`** off current `origin/qa`. Small commits, last no `[wip]`, push after each. **60-min limit. Commit nothing named cc-autopilot-status.md. No workflow edits. No QA data changes. No CI e2e runs.** Locales last, one per commit, all 12. Self-tests + tsc + build green. T1 tests.
> **Migration rule:** ONE additive migration, `prisma/migrations/20261222090000_venue_payment_deadline/migration.sql` + `schema.prisma` change. Additive only (new enum + nullable/defaulted column), safe for the live QA app before merge. Do NOT apply it anywhere — chat applies it to QA via Supabase after reading it. Put the exact SQL in the status file. No new table (RLS rule n/a).

Decided by Hitesh 22 Dec: **the venue owner sets how long the organiser has to pay after a request is accepted** (today hard-coded 48 h; the receiver sets the rules).
- Schema: `enum VenuePaymentDeadline { HOURS_24 HOURS_48 DAYS_7 EVENT_DAY }`, `Venue.paymentDeadline VenuePaymentDeadline NOT NULL DEFAULT 'HOURS_48'` (existing venues keep today's behaviour).
- Venue create/edit: a "Payment deadline after you accept" select (24 hours · 48 hours · 7 days · Until the event day) with one-line help "How long the organiser has to pay you after you accept."
- Accept: `expiresAt` computed from the venue's setting (EVENT_DAY = end of the event day IST, never before 24 h from accept unless the event is sooner — then the event start). One pure `paymentExpiresAt(acceptedAt, deadline, eventStart)` with self-tests (each option, event sooner than the window, IST day boundary).
- Show it BEFORE the request is sent (organiser request form / venue page for organisers: "Pay within 48 hours of acceptance" / "Pay by the event day") and on the accepted card ("Pay by {date time}") — GEN-2612-017 spirit.
- Expiry job (`venue-direct-pay.server.ts`) keeps using `expiresAt` (no change beyond how it's set).
- FAQ copy already says the owner sets it — no change.
Specs: owner sets 7 days → organiser sees "Pay within 7 days of acceptance" before requesting.

Status file: head; migration SQL; files; tests; **What this touches**; Human check: owner changes the deadline, organiser sees it before sending and after acceptance.
