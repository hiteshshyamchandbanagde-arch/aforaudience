#!/bin/sh
# Vercel "Ignored Build Step" (vercel.json ignoreCommand).
# Exit 0 = skip the build, exit 1 = build. Logic + rules live in
# scripts/vercel-ignore-build.mjs (unit-tested by vercel-ignore-build.test.ts).
# If node is missing or the script crashes oddly, build (never skip on doubt).
dir=$(dirname "$0")
if ! command -v node >/dev/null 2>&1; then
  echo "vercel-ignore-build: BUILD (node not found)"
  exit 1
fi
node "$dir/vercel-ignore-build.mjs"
code=$?
if [ "$code" -eq 0 ]; then exit 0; fi
exit 1
