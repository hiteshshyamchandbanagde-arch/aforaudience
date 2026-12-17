// BUG-2612-002 (Hitesh QA 13-14 Dec 2026) - the post-signup Welcome screens
// had no brand: step 1 showed "AforAudience" as plain text and the final
// "You're all set" card had no logo. Regression shape: on origin/qa
// src/lib/brand-heading.ts does not exist and WelcomeSequence renders neither
// BrandWordmark nor NewLogoMark, so this fails; on the branch it passes.
//
//   npx tsx scripts/welcome-brand.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { splitBrandHeading, BRAND_NAME } from '../src/lib/brand-heading'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('splitBrandHeading splits around the brand name', () => {
  assert.deepEqual(splitBrandHeading('Welcome to AforAudience'), ['Welcome to ', ''])
  assert.deepEqual(splitBrandHeading('AforAudience में आपका स्वागत है'), ['', ' में आपका स्वागत है'])
  assert.deepEqual(splitBrandHeading('AforAudience-এ স্বাগতম'), ['', '-এ স্বাগতম'])
  assert.equal(splitBrandHeading("You're all set"), null)
})

test('every locale keeps the brand name in step1Heading (so the wordmark shows)', () => {
  const dir = 'src/lib/i18n/dictionaries'
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'))
  assert.equal(files.length, 12)
  for (const f of files) {
    const m = readFileSync(`${dir}/${f}`, 'utf8').match(/^    step1Heading: "([^"]*)"/m)
    assert.ok(m, `${f}: step1Heading`)
    assert.ok(m[1].includes(BRAND_NAME), `${f}: "${m[1]}" names ${BRAND_NAME}`)
  }
})

test('WelcomeSequence: logo mark + red-A wordmark on step 1, logo mark on the final card', () => {
  const src = readFileSync('src/components/WelcomeSequence.tsx', 'utf8')
  assert.match(src, /import BrandWordmark from '@\/components\/brand\/BrandWordmark'/)
  assert.match(src, /import NewLogoMark from '@\/components\/brand\/NewLogoMark'/)
  const s1 = src.indexOf('{step === 1 && (')
  const s2 = src.indexOf('{step === 2 && (')
  const step1 = src.slice(s1, s2)
  assert.match(step1, /<NewLogoMark spot="welcome" \/>/)
  assert.match(step1, /step1Parts\[0\]\}<BrandWordmark \/>\{step1Parts\[1\]\}/)
  assert.ok(step1.indexOf('<NewLogoMark') < step1.indexOf('<h1'), 'mark above the heading')
  const step4 = src.slice(src.indexOf('{step === 4 && ('))
  assert.match(step4, /<NewLogoMark spot="welcome-done" \/>/)
})

test('welcome-card marks are a block with no negative margins (no overlap with the heading)', () => {
  // e2e run 49381574529: the inline mark's -0.15em block margins let it
  // overhang ~11px into the "Welcome to AforAudience" heading below.
  const src = readFileSync('src/components/brand/NewLogoMark.tsx', 'utf8')
  assert.match(src, /const standalone = spot === "welcome" \|\| spot === "welcome-done"/)
  const m = src.match(/standalone\s*\?\s*(\{[^}]*\})/)
  assert.ok(m, 'standalone style branch')
  assert.match(m[1], /display: "block"/)
  assert.ok(!/marginBlock|verticalAlign|-0\./.test(m[1]), `no negative margin / overhang: ${m[1]}`)
})

test('welcome-brand e2e measures mark and heading in one frame, never presses the All-set "Not now"', () => {
  // e2e run 49407186865: the card slides up on mount (afa-sheet-mount), and
  // two separate boundingBox() calls caught the mark and the heading at
  // different points of the slide -> a false ~10px overlap. The All-set card
  // also has a "Not now" (it completes onboarding), so allSet.or(notNow) was
  // a strict-mode error. Measured on the 92006c8 preview: no real overlap.
  const spec = readFileSync('e2e/welcome-brand.spec.ts', 'utf8')
  assert.ok(!/mark\.boundingBox\(\)/.test(spec), 'no separate mark.boundingBox()')
  assert.match(spec, /page\.evaluate\(\(\) => \{[\s\S]*?new-logo-mark[\s\S]*?welcome-step1-heading[\s\S]*?return h\.top - m\.bottom/)
  assert.ok(!/allSet\.or\(notNow\)/.test(spec), 'All-set card has a "Not now" too')
  assert.match(spec, /allSet\.or\(enable\)/)
})

test('new logo OFF: no mark row on the welcome cards (OFF render unchanged)', () => {
  // e2e run 49407186865: with the new logo OFF the mark renders nothing, but
  // its wrapper div kept its margin, so the All-set card grew 226 -> 238px.
  const src = readFileSync('src/components/WelcomeSequence.tsx', 'utf8')
  assert.match(src, /const newLogo = useNewLogo\(\)/)
  for (const spot of ['welcome', 'welcome-done']) {
    const re = new RegExp(`\\{newLogo && \\(\\s*<div [^>]*>\\s*<NewLogoMark spot="${spot}" />\\s*</div>\\s*\\)\\}`)
    assert.match(src, re, `${spot}: wrapper only when the new logo is ON`)
  }
})

console.log(`\n${passed} passed`)
