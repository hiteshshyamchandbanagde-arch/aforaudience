// BUG-2612-037 - "Save as Draft" must never show "Publishing...".
// Unit checks for saveButtonLabel plus a source check on each of the four
// forms (venue create/edit, event create/edit): the busy label of each
// button comes from saveButtonLabel with that button's own action, and
// the draft button's busy label is the "Saving draft..." copy.
//
//   npx tsx scripts/save-action.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { saveButtonLabel } from '../src/lib/save-action'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('draft click: publish button keeps its idle label, draft shows "Saving draft..."', () => {
  assert.equal(saveButtonLabel('publish', 'draft', 'Publish', 'Publishing...'), 'Publish')
  assert.equal(saveButtonLabel('draft', 'draft', 'Save as Draft', 'Saving draft...'), 'Saving draft...')
})

test('publish click: publish shows "Publishing...", draft keeps its idle label', () => {
  assert.equal(saveButtonLabel('publish', 'publish', 'Publish', 'Publishing...'), 'Publishing...')
  assert.equal(saveButtonLabel('draft', 'publish', 'Save as Draft', 'Saving draft...'), 'Save as Draft')
})

test('nothing saving: both idle', () => {
  assert.equal(saveButtonLabel('publish', null, 'Publish', 'Publishing...'), 'Publish')
  assert.equal(saveButtonLabel('draft', null, 'Save as Draft', 'Saving draft...'), 'Save as Draft')
})

const FORMS = [
  'src/app/dashboard/venue/create/page.tsx',
  'src/app/dashboard/venue/[id]/edit/page.tsx',
  'src/app/dashboard/organiser/events/create/page.tsx',
  'src/app/dashboard/organiser/events/[id]/edit/page.tsx',
]

for (const file of FORMS) {
  test(`${file}: busy labels follow the clicked button`, () => {
    const src = readFileSync(join(__dirname, '..', file), 'utf8')
    // The old shared-flag ternary on a button label is gone.
    assert.doesNotMatch(src, /\{saving \? /, 'a button label still switches on the shared `saving` flag')
    assert.match(src, /saveButtonLabel\('publish', /, 'publish button label via saveButtonLabel')
    assert.match(src, /saveButtonLabel\('draft', [^)]*savingDraft\)/, 'draft button shows the "Saving draft..." copy')
    assert.match(src, /setSavingAction\('draft'\)/, 'draft click records the draft action')
    assert.match(src, /setSavingAction\('publish'\)/, 'publish click records the publish action')
  })
}

console.log(`\n${passed} passed`)
