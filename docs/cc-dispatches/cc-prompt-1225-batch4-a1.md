# CC dispatch: batch 4 part A1 - sign-in guard, notifications after an idle sign-out

## Common rules (top of every part)
> Continue on the EXISTING branch **`batch/1227`** (if missing, stop and report). No rebase, no force-push. **90-min limit.** One item at a time, commit and push after each (`[wip]` on all but the LAST commit). No PR, no merge, no edits under .github/workflows/. docs/testing-rules.md applies: each test fails on origin/qa and passes on the branch. If an item proves bigger than described, finish the others and report it.
> Browser tests: only the specs named, one file at a time, retries 0, never the suite, only rows your spec made. QA has the Razorpay and UPI flags ON: mock a flag whenever a test depends on it. New pictures use `expectIsolatedShot`. New strings in all 12 dictionaries, one file per edit. India time everywhere, one `now` per request.
> Before the last commit: `prisma generate`, tsc, ALL self-tests, design-token checker and ratchet. Status file, up to 50 lines: head; per item cause, change, before/after; tests per file and size; anything not run; every default chosen; Human check list. Never a personal name in texts or documents.

**Order:** as numbered

1. **Schema.** `prisma/migrations/20261227100000_batch4/migration.sql` is already on the branch and applied to QA. Do not change it. Add the same fields and the model `ArtistOverlapRequest` to `prisma/schema.prisma` (the partial unique index stays in SQL only, with a comment), `prisma generate`, run the migration replay self-test. Own commit.

2. **Tapping a notification shows the sign-in page although the person is signed in** (iPhone, home screen app, 25 Dec, 15:36). Seen: header says SIGN OUT, page is /login. A second notification a few minutes later opened the right page, so it happens only sometimes.
   - *Known from the code:* next-auth 4.24.14 checks the session again whenever the app comes back to the screen; when that request fails for any reason it returns null, so `useSession` says `unauthenticated`. About 40 pages then do `router.push('/login')` at once. The login page never sends a signed-in person on. `/tickets` already handles this case.
   - *Likely, not proven:* the phone had just been unlocked, the network was not ready, the check failed. Reproduce first: signed in on /profile and on the notes page, let ONE `/api/auth/session` request fail on `visibilitychange`, together with a service worker `client.navigate`. If this does not reproduce it, say so clearly in the status file, and still build the fix below: the weakness is real.
   - *Fix:* one shared guard for all pages. On `unauthenticated` ask `/api/auth/session` again (short waits, about 3 tries). Only a clear answer "no session" sends to /login, with the current address as `next` (own-site paths only, no open redirect). A failed request keeps the page or shows "No connection, try again". A session that comes back must also reach the header.
   - /login while signed in: go on to `next`, else home. After sign-in (password, OTP, Google) honour `next`; today it goes to "/". Keep the existing `role` behaviour. No loop for suspended or invalidated accounts.
   - The note notification links to `/dashboard/admin/feedback`: add `#event-notes` so it opens the right section. Check that the service worker's `navigate` keeps the hash and that an app already on that page still scrolls.
   - Tests: self-test of the guard (fail, fail, ok; real sign-out; suspended); e2e with a failing session request at 390; `admin-review-section`; a self-test that no page pushes to /login by itself any more.

3. **Admin loses notifications after 30 idle minutes** (approved by the owner). `IdleTimeoutGuard` signs an admin out after 30 minutes without a touch (organiser and venue owner 24 hours) through `signOutAndClearCache`, which deletes the phone's push registration.
   - Reproduced on 25 Dec: registered at 19:54 after hours in the background; the app was opened again at about 20:00, signed out with the inactivity message, and at 20:03 the registration was gone.
   - Rule: the idle sign-out stays, but keeps this device's registration. A sign-out by hand still removes it, and so does a suspended or invalidated account. Another person signing in on the device takes the registration over, as today.
   - Tapping a notification after an idle sign-out: sign in, then on to the notification's page.
   - Self-test for each kind of sign-out, and the case above: long idle in the background, app comes back, signed out, registration kept.

Run live, both sizes: the new guard spec, `admin-review-section`. List in the status file every page changed for item 2.
