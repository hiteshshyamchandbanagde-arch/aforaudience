// B7 item 5 (23 Dec) - after someone is tagged at checkout, "Skip for
// now" reads "Done".
//
//   npx tsx scripts/tag-skip-label.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tagSkipLabel } from '../src/lib/tag-skip-label'

const copy = { tagSkipForNow: 'Skip for now', tagDone: 'Done' }
assert.equal(tagSkipLabel(0, copy), 'Skip for now')
assert.equal(tagSkipLabel(1, copy), 'Done')
assert.equal(tagSkipLabel(3, copy), 'Done')
console.log('ok - label follows the tagged count')

const src = readFileSync(new URL('../src/components/ContributionMoment.tsx', import.meta.url), 'utf8')
assert.match(src, /tagSkipLabel\(taggedCount, tr\.checkoutPage\)/)
assert.match(src, /onTagsChange=\{\(tags\) => setTaggedCount\(/)
console.log('ok - You\'re going tagger uses it')

const en = readFileSync(new URL('../src/lib/i18n/dictionaries/en.ts', import.meta.url), 'utf8')
assert.match(en, /tagDone: "Done"/)
console.log('ok - en string\n\n3 passed')
