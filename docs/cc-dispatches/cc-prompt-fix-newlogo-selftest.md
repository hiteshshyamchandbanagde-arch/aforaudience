# CC dispatch: qa self-test red after #811 — update round-2 mark assertion (Rule 4: real test drift)

> **New branch `fix/newlogo-selftest` off `origin/qa`.** One commit (no `[wip]`). 10-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only `npx tsx scripts/new-logo-preview.test.ts`.

## Facts
`scripts/new-logo-preview.test.ts:112` ("round 2: header mark ~23% larger (1.6em)") reads `NewLogoMark.tsx` source and asserts the literal `height: "1.6em"` and `marginBlock: "-0.15em"`. #811 made the style a ternary (`header ? "2.1em" : "1.6em"`, `header ? "-0.4em" : "-0.15em"`), so the literal no longer exists → design-tokens self-test step fails on qa `7004d04`.

## Do
Update that test (do not delete it): non-header spots keep 1.6em / -0.15em; `spot="header"` uses 2.1em / -0.4em; both keep `verticalAlign: "-0.3em"`; 1.3em never appears. Match on the actual tokens in the ternary (no loosening to "contains 'em'"). Show it fails on `origin/qa` and passes on the branch.

## Finish
Status file: pushed head, before/after. No Human check.
