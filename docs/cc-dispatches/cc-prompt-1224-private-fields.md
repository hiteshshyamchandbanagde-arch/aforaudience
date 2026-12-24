# CC dispatch: URGENT - public pages send private fields to visitors

> **P0 security.** Two branches: **`fix/private-fields-1224`** off current `origin/qa`, then **`hotfix/private-fields-1224`** off `origin/main` with only this fix. **90-min limit.** Commit and push after each step (`[wip]` on all but the LAST commit of each branch). No PR, no merge, no migration, no edits under .github/workflows/. docs/testing-rules.md applies. Never print, log or commit a real email, phone, hash, UPI or PAN: tests and the report name FIELDS only.

**Confirmed on QA by chat:** the public event page (no login) carries, in the page source, each lineup artist's `email`, `phone`, `password` (bcrypt hash), `tokenVersion`, lock and suspend fields, saved location; and the organiser's whole row (`walletBalance`, `upiId`, `upiQrUrl`, `razorpayAccountId`, `panNumber`, `gstin`). Same code on main.

Known sources:
- `src/app/(public)/events/[id]/page.tsx`: `artist: { include: { user: true } }`, `organiser: true`, then `...event` to the client component.
- `GET /api/events/[id]`: whole organiser, whole artist (UPI), whole lineup rows (fee, buy-in, payment and refund references).
- `GET /api/artists/[id]` and `src/app/(public)/artists/[id]/page.tsx`: whole Performance rows; the page query also includes the artist's UPI.
- `GET /api/tours/[slug]`, `src/app/(public)/tours/[slug]/page.tsx`: whole artist and lineup rows.
- `GET /api/venues/[id]`, `src/app/venues/page.tsx`, `src/app/venues/[id]/page.tsx`: whole owner row.

1. **Fix at the query.** One shared file (e.g. `src/lib/public-select.ts`) with Prisma `select` objects for public user, artist, organiser, lineup row, venue and event. Only fields the public UI really renders. Use them in every source above. No whole record is spread into a response or client props. Keep what the pages need (names, avatar, bio, slot, reviews, prices the public already sees; whether `compensationType` / fee terms are public follows what the page shows today). If a client component needs a private value only for a check (e.g. "is this my event"), compute it on the server and send a boolean.
2. **Find the rest.** Go through EVERY page, layout and route that a visitor without login can reach, and every server page that passes a Prisma object to a client component, logged-in ones too: a logged-in user must not receive ANOTHER person's email, phone, hash, UPI, PAN, GSTIN, wallet or payment references unless the feature shows it (UPI to the payer, contact on an agreed booking). Also check `generateMetadata`, JSON-LD, posters, `events` list, home, search, wall of fame, reviews, messages, follow lists, companions search, check-in list. List each finding with file and field, and fix it.
3. **Safety net.** Prisma client: global `omit` for `User.password` (and token fields if any). Places that need the hash (login, change password, reset) ask for it explicitly. Check that login, signup, password change, reset and admin login still work.
4. **Tests that stop it coming back.**
   - Self-test: no whole-record include of user / organiser / owner / artist in public pages and public routes; the shared selects contain none of the forbidden keys. Must fail on `origin/qa` today.
   - e2e without login (`e2e/public-private-fields.spec.ts`): fetch the HTML source and the public addresses for an event with a lineup, an artist, a venue, a tour and the lists; none contains the forbidden KEYS (`password`, `email`, `phone`, `upiId`, `upiQrUrl`, `panNumber`, `gstin`, `razorpayAccountId`, `walletBalance`, `tokenVersion`, `lockedUntil`, `suspendReason`, `payerReference`, `onlinePaymentId`, ...) as data keys. Beware of translation strings that use words like "email" as keys: check for them inside the data, not the dictionary. On failure print key and address, NEVER the value. Before: red on current QA; after: green.
5. **Hotfix branch from main.** The same fix on `origin/main`, minimal: only what closes the leak and its tests, no other change from qa, no schema change. main has older code: check its own list of sources again (step 2 on main, too).

Before the last commit of each branch: `prisma generate`, tsc, ALL self-tests, design-token checker and ratchet, `next build`.
Browser tests, retries 0, both sizes, one file at a time, on the qa branch: the new spec, `smoke`, `login-code-case`, `registration`, `organiser-lineup-mobile`, `legal-pages`, and the specs that open the public event, artist, venue and tour pages (name them). On the hotfix branch: the new spec, `smoke`, `login-code-case`, `registration`, run against a local build or its preview.
Status file (up to 60 lines): both heads; every leak found (file, field, who could see it, on main yes/no); before/after; tests per branch; anything not run; anything you were unsure is public.
