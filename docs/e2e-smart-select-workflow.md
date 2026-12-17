# e2e-preview.yml: smart selection steps (to apply by hand)

Dispatch `cc-prompt-e2e-smart-select.md` §4. CC cannot edit `.github/workflows/` (the app has no `workflows` permission; the edit was also blocked in the 6 Dec run), so this is the change for chat or Hitesh to apply in the same PR. The selector (`scripts/e2e-select.mjs`) and map (`e2e/impact-map.json`) are already on the branch, with tests in `scripts/e2e-select.test.ts`.

`e2e/ci-summary.mjs` needs no change: it already adds up any number of result files and reports any missing one.

The `target` job, the shared `e2e-qa-shared-fixtures` concurrency queue and `e2e.yml` (nightly) stay as they are.

## 1. Trigger
```yaml
  pull_request:
    # labeled: e2e:full / e2e:approved / e2e:skip re-decide the tier.
    types: [opened, ready_for_review, labeled]
    branches: [qa, main]
```

## 2. In job `e2e-preview`: checkout with full history, then select
~~~yaml
      - uses: actions/checkout@v5
        with:
          ref: ${{ github.event.deployment.sha || github.event.pull_request.head.sha }}
          fetch-depth: 0

      # Tier 0: nothing. Tier 1: touched areas + smoke. Tier 2: six shards,
      # only with label e2e:approved. A qa->main release is always full.
      - name: Select e2e tier
        id: select
        env:
          GH_TOKEN: ${{ github.token }}
          GITHUB_TOKEN: ${{ github.token }}
        run: |
          sha="${{ github.event.deployment.sha || github.event.pull_request.head.sha }}"
          repo="${{ github.repository }}"
          git fetch --quiet --no-tags origin +refs/heads/qa:refs/remotes/origin/qa
          pr="${{ github.event.pull_request.number }}"
          base="${{ github.event.pull_request.base.ref }}"
          if [ -z "$pr" ]; then   # deployment_status: find the open PR for this head
            pr=$(gh api "repos/$repo/commits/$sha/pulls" --jq "[.[] | select(.state == \"open\" and .head.sha == \"$sha\")][0].number // \"\"" 2>/dev/null || echo "")
            base=$(gh api "repos/$repo/pulls/$pr" --jq '.base.ref' 2>/dev/null || echo "")
          fi
          if [ "$base" = "main" ]; then
            printf 'tier=2\napproved=true\nspecs=\nsmoke_specs=\nsmoke_grep=\nreason=qa->main release: always the full suite\n' >> "$GITHUB_OUTPUT"
          else
            PR_NUMBER="$pr" node scripts/e2e-select.mjs --base origin/qa --head "$sha"
          fi

      - name: Tier summary
        env:
          TIER: ${{ steps.select.outputs.tier }}
          REASON: ${{ steps.select.outputs.reason }}
        run: |
          { echo "### e2e tier $TIER"; echo '```'; echo "$REASON"; echo '```'; } >> "$GITHUB_STEP_SUMMARY"
          if [ "$TIER" = "0" ]; then
            echo "::notice title=e2e-preview::Tier 0: no e2e needed - $(echo "$REASON" | tr '\n' ';')"
          else
            echo "::notice title=e2e-preview::Tier $TIER - $(echo "$REASON" | head -5 | tr '\n' ';')"
          fi

      - name: Tier 2 needs Hitesh's OK
        if: steps.select.outputs.tier == '2' && steps.select.outputs.approved != 'true'
        run: |
          echo "::error::Tier 2: full e2e needs Hitesh's OK - add label e2e:approved"
          exit 1
~~~

## 3. Gate the existing steps
- `Preview URL (...)`, `actions/setup-node`, `Install dependencies`, `Install Playwright browser`: add `steps.select.outputs.tier != '0'` to their `if:` (Tier 0 then ends green with only the notice).
- Each of the six `e2e shard N/6` steps: `if: ${{ !cancelled() && steps.select.outputs.tier == '2' }}`.

## 4. Tier 1 steps (before the shards)
```yaml
      # Two runs: --grep would otherwise also filter the area specs.
      - name: e2e tier 1 - touched areas against the preview
        if: ${{ !cancelled() && steps.select.outputs.tier == '1' && steps.select.outputs.specs != '' }}
        timeout-minutes: 15
        run: npx playwright test ${{ steps.select.outputs.specs }}
        env:
          CI: true
          E2E_DATABASE_URL: ${{ secrets.E2E_DATABASE_URL }}
          E2E_JSON_OUT: e2e-results/tier1-areas.json
          PLAYWRIGHT_HTML_OUTPUT_DIR: playwright-report/tier1-areas

      - name: e2e tier 1 - smoke against the preview
        if: ${{ !cancelled() && steps.select.outputs.tier == '1' }}
        timeout-minutes: 15
        run: npx playwright test ${{ steps.select.outputs.smoke_specs }} --grep "$SMOKE_GREP"
        env:
          CI: true
          SMOKE_GREP: ${{ steps.select.outputs.smoke_grep }}
          E2E_DATABASE_URL: ${{ secrets.E2E_DATABASE_URL }}
          E2E_JSON_OUT: e2e-results/tier1-smoke.json
          PLAYWRIGHT_HTML_OUTPUT_DIR: playwright-report/tier1-smoke
```

## 5. Summary step: the tier's result files
```yaml
      - name: Summary annotation (pass/fail counts)
        if: always()
        env:
          E2E_SUMMARY_LABEL: e2e-preview
          TIER: ${{ steps.select.outputs.tier }}
          APPROVED: ${{ steps.select.outputs.approved }}
          AREA_SPECS: ${{ steps.select.outputs.specs }}
        run: |
          case "$TIER" in
            1) files="e2e-results/tier1-smoke.json"; [ -n "$AREA_SPECS" ] && files="e2e-results/tier1-areas.json $files"
               node e2e/ci-summary.mjs $files ;;
            2) [ "$APPROVED" = "true" ] || exit 0
               node e2e/ci-summary.mjs e2e-results/shard-{1,2,3,4,5,6}.json ;;
            *) echo "Tier $TIER: no e2e ran" ;;
          esac
```

## Notes
- Labels needed in the repo: `e2e:full`, `e2e:approved`, `e2e:skip`, `e2e:preview-only`.
- `e2e:skip` counts only when added by Hitesh's account (checked through the issue events API); the job summary says so when it is ignored.
- `e2e:preview-only` (Hitesh, 12 Dec 2026; Hitesh's account only, like `e2e:skip`): a computed Tier 2 becomes Tier 1 (touched areas + smoke; `e2e/new-logo-preview.spec.ts` and `e2e/brand-logo.spec.ts` are added when `src/components/brand/**`, `src/lib/new-logo-preview.ts`, `HomeHeader`, `SiteNav` or `MobileTopBar` changed). Use it only when every behaviour change is behind a preview flag (e.g. `?newlogo=1`) and the flag-OFF render is unchanged and asserted by a spec; the full suite still runs nightly and on every qa→main release. It never lowers Tier 1/0 and `e2e:full` wins.
- A label event reruns the job in the shared queue. A Tier 2 PR without `e2e:approved` fails quickly, so nothing merges untested.

## Re-check on real PRs (tuning round, 7 Dec 2026)
Two changes: `src/lib/i18n/dictionaries/*.ts` are Tier 1 (smoke + the other files' areas; i18n code stays Tier 2), and `tier2Keywords` only apply under `src/**` and `prisma/**` (`tier2KeywordPaths`). Files from `git diff --name-only` (merged PRs: the squash commit vs its parent; open ones: `origin/qa...<branch>`). Old = selector before this round.

| PR | Files | Old | New | Reason (new) |
|---|---|---|---|---|
| #795 pay-at-entry wording | 12 | 2 | 2 | real risk: `src/app/api/bookings/**`, `src/lib/email.ts`, `src/lib/pay-at-entry.ts`, shared components, keyword `seat` in `SeatSelectionClientPage.tsx` |
| #796 partner screens clarity (open) | 21 | 2 | **1** (19 specs) | was Tier 2 only for the 12 dictionaries; now artist + organiser + venue areas + smoke |
| #797 paid-off safety (open) | 3 | 2 | **1** (10 specs) | was Tier 2 only for keyword `booking` in `e2e/admin-paid-bookings.spec.ts`; now admin area + that spec + smoke |
| #799 new AFA logo | 25 | 2 | 2 | `e2e/helpers/test.ts`, `src/app/layout.tsx`, `src/lib/**`, `src/app/api/posters/**`, `src/components/BrandLoader.tsx`; also `public/*.png` icons (no rule: fail safe) |
| #800 e2e within free minutes | 3 | 2 | 2 | `.github/workflows/**` |
| #802 register-fit waits for OTP flag | 1 | 1 | 1 | changed spec runs itself + smoke |
| #803 Vercel ignore build | 8 | 2 | 2 | `vercel.json`, `.github/workflows/design-tokens.yml`, `scripts/vercel-ignore-build.*` (no rule: fail safe) |
| `feat/new-logo-preview` vs `qa` | 39 | 2 | 2 | `src/proxy.ts`, `src/app/layout.tsx`, `src/lib/new-logo-preview.ts`, shared components, keyword `auth` on `src/app/(auth)/**`; also `public/brand/v2/*` (no rule: fail safe) |

Still Tier 2 and arguably too wide (not changed this round, the nightly is the backstop): static images under `public/` (icons, `public/brand/**`) hit the fail safe; they could be Tier 1 (smoke) like dictionaries. `scripts/*.ts` that aren't tests (e.g. `scripts/vercel-ignore-build.*`, `scripts/gen-pwa-icons.py`) also hit the fail safe. The others above are real Tier 2 changes.
