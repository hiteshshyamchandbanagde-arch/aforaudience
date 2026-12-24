# CC dispatch: URGENT - browser check of the production hotfix, no code change

> Branch **`hotfix/private-fields-1224`** at **580bee294edbb6eda68c7dfd6a5d790247215ab2**. **25-min limit. NO commits, no push, no PR, no merge.** Only run tests and report. Never print a private value.
> Target: the branch's own Vercel preview https://aforaudience-2lcwrms4u-hitesh-shyamchand-bangade-s-projects.vercel.app (PLAYWRIGHT_BASE_URL). It uses the QA database. If the preview cannot be opened from the runner, say so at once and use a local build with a correct login setup instead.

Run with retries 0, both sizes, one file at a time, using the hotfix branch's own test files:
1. `public-private-fields.spec.ts`
2. `artist-events-load.spec.ts` (Find Gigs shows the real fee and buy-in)
3. `login-code-case.spec.ts`, `registration.spec.ts`, `smoke.spec.ts`
4. By hand in a small script, logged out: open the public page of one event with a lineup, one artist, one venue and one tour (if any): HTTP 200, the title and artist names are rendered, no error page.
The branch is older than QA: a test can fail only because QA's settings changed since 18 Dec (flags, texts). For every failure say whether the same test fails the same way on plain `origin/main` code, and prove it.

Status file: per file passed / failed at each size; step 4 results; one line: is the hotfix safe to release, yes or no, and why.
