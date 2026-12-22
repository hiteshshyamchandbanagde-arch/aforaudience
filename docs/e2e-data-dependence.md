# e2e data dependence audit (20 Dec 2026)

Why: PR #835's full run (50605373150) had 6 failures that came from data created by hand on QA, not from the PR (two real Mumbai events; Vinayak's new venue bookings). Rule: `docs/testing-rules.md` T8. A spec owns its data; a precondition on shared QA data is a `block` check in the orchestrator (`e2e/helpers/orchestrator.ts`), so a conflict stops the run in about a minute with one message (check, rows, specs, fix).

## Fixed in this dispatch

| Spec:line (before) | What it assumed | Change |
|---|---|---|
| `e2e/zero-events-copy.spec.ts:24-25` | QA's Mumbai has no events (`expect(events).toHaveLength(0)`) | The spec serves `/api/events?city=Mumbai` as `[]` with `page.route`. "Mumbai is offered" is now the `venue-cities` block check. |
| `e2e/venue-past-requests-icons.spec.ts:33-48` | The mocked past booking was copied from Vinayak's latest real booking | One fixed synthetic booking (Koregaon Park Lounge, Omkar Live Presents, ₹37,417, 1 Oct 2026). These are the same strings the baseline was taken with, so the baseline is unchanged. |

## Still depending on shared QA data (registered as block checks, not fixed)

| Spec:line | What it assumes | Block check | Suggested change |
|---|---|---|---|
| `e2e/artist-events-load.spec.ts:40`, `:89` | At least one city has an approved venue | `venue-cities` | Serve `/api/venues/cities` from the spec |
| `e2e/events-city-empty.spec.ts:25` | At least one city has an approved venue | `venue-cities` | Serve `/api/venues/cities` from the spec |
| `e2e/events-count-copy.spec.ts:33` | At least one city has an approved venue | `venue-cities` | Serve `/api/venues/cities` from the spec |
| `e2e/venue-rates.spec.ts:27` | At least one approved venue (reads the first from `/api/venues`) | `venue-cities` | Read-only; needs a real venue page, so it can't be served from the spec |
| `e2e/events-count-copy.spec.ts:52` | 2 public events more than a day ahead | `upcoming-events` | Serve 2 synthetic events (as `discover-carousels` already builds its copies) |
| `e2e/plurals.spec.ts:45` | 1-2 public events more than a day ahead | `upcoming-events` | Serve synthetic events instead of cutting the real list down |
| `e2e/discover-carousels.mobile.spec.ts:41-42` | One public event more than a day ahead, used as the template ("built from real") | `upcoming-events` | Fixed synthetic template event |
| `e2e/artist-browse-events.spec.ts:91` | At least one past public event (e.g. Tuesday Night Open Mic) | `past-events` | Add a synthetic past event to the served list |
| `e2e/dashboard-i18n-organiser.spec.ts:186`, `:350` | Omkar has events and a Tour | `omkar-events-and-tour` | Seed-owned fixture event/tour (like `pay-at-entry-fixture`), or serve them |
| `e2e/organiser-sales-split.spec.ts:72` | Omkar has events | `omkar-events-and-tour` | Same as above |
| `e2e/unfinished-checkout.spec.ts:72` | Atul holds CONFIRMED Jaipur Mic Gala 100 tickets | `atul-jaipur-tickets` | Serve the `/api/bookings` answer from the spec |
| `e2e/venue-sales-empty.spec.ts:47` | Vinayak owns at least one venue | `vinayak-venues` | Serve the venues in the sales answer from the spec |

The DB-backed checks (`omkar-events-and-tour`, `atul-jaipur-tickets`, `vinayak-venues`) are skipped when the run has no `E2E_DATABASE_URL`. All block checks only read; none changes shared data. A block check stops a run only when one of its specs is selected (or the whole suite / a shard runs).

## How the audit was done

`grep` over `e2e/*.spec.ts` for `expect(..., "QA ...")`, `"... in QA"`/`"on QA"` labels, `toHaveLength(0)`, `toBeGreaterThan(0)` on API lists, and `template = ` / `[0]` copies of real rows ("built from real"). Personas' saved city/locale and fixture dates are not on this list: they are e2e-owned and the orchestrator's heal checks put them back.
