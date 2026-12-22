# CC dispatch: 22 Dec (day) — G5 FIX-1: partner "Saved" link inside Profile missing (BUG-2612-033)

> Existing branch **`fix/g5-nav-layout-1222`** (PR #844; chat rebased it onto qa, head 84cec35 — `git fetch` and check out from origin; never merge). Last commit no `[wip]`. **30-min limit. Commit nothing named cc-autopilot-status.md. No workflow edits, no migrations, no QA data changes.** T2: don't weaken the spec.

Short run on 84cec35: 361 passed, **1 failed**, PRODUCT class:
`e2e/partner-dashboard-tab.spec.ts:25` [mobile-chrome] organiser (Omkar) on /profile → `locator('a[href="/saved"]').first()` **not found** (Dashboard tab check passed before it).

Decision (Hitesh 21 Dec): for partners, Saved moves from the bottom bar to **a link inside Profile**. So a partner on /profile at 390 px must see a visible "Saved" row/link to `/saved`. Find why it's missing on mobile (rendered only in a desktop sidebar? behind a role check that misses ORGANISER? inside a collapsed section? only for multi-role users?) and fix the PRODUCT so every partner role (organiser, venue owner, artist, admin) gets the visible Saved link on /profile at 390 and 1440; audience Profile unchanged (they keep Saved in the bar). If the spec's locator is wrong for a correctly rendered link (e.g. href has a query/locale prefix), fix the product href to plain `/saved` rather than loosening the spec. Self-test or component test for the role → link rule. Run this one spec locally if possible; report.

Status file: head, cause, fix, test evidence.
