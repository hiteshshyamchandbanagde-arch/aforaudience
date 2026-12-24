// B6 item 1 - Edit page "Save & Publish" on a draft publishes, "Save as
// Draft" on a draft saves without the unpublish check. Run with:
//
//   npx tsx scripts/edit-save-publish.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isAlreadyDraft, publishFlagForEditSave } from '../src/lib/edit-save-publish'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('Save & Publish sends publish:true from DRAFT, PENDING_APPROVAL and APPROVED', () => {
  for (const s of ['DRAFT', 'PENDING_APPROVAL', 'APPROVED']) assert.equal(publishFlagForEditSave(s, 'publish'), true, s)
})

test('Save as Draft on a DRAFT sends no publish flag (plain save)', () => {
  assert.equal(publishFlagForEditSave('DRAFT', 'draft'), undefined)
})

test('Save as Draft on a live event still unpublishes (server checks blockers)', () => {
  assert.equal(publishFlagForEditSave('PENDING_APPROVAL', 'draft'), false)
  assert.equal(publishFlagForEditSave('APPROVED', 'draft'), false)
})

test('cancelled event never sends a publish flag', () => {
  assert.equal(publishFlagForEditSave('CANCELLED', 'publish'), undefined)
  assert.equal(publishFlagForEditSave('CANCELLED', 'draft'), undefined)
})

test('isAlreadyDraft', () => {
  assert.equal(isAlreadyDraft('DRAFT'), true)
  assert.equal(isAlreadyDraft('APPROVED'), false)
  assert.equal(isAlreadyDraft(undefined), false)
})

test('edit page uses the helper for both buttons', () => {
  const src = read('src/app/dashboard/organiser/events/[id]/edit/page.tsx')
  assert.match(src, /save\(publishFlagForEditSave\(event\.status, 'publish'\)\)/)
  assert.match(src, /save\(publishFlagForEditSave\(event\.status, 'draft'\)\)/)
  assert.doesNotMatch(src, /save\(event\.status === 'APPROVED' \? true : undefined\)/)
})

test('PATCH route skips the unpublish blockers for a draft', () => {
  const src = read('src/app/api/events/[id]/route.ts')
  assert.match(src, /if \(!publish && isAlreadyDraft\(event\.status\)\)/)
})

test('item 2: edit form loads once per user, not on every session refetch', () => {
  const src = read('src/app/dashboard/organiser/events/[id]/edit/page.tsx')
  assert.match(src, /\}, \[sessionUserId, id\]\)/)
  assert.doesNotMatch(src, /\}, \[session, id\]\)/)
})

console.log(`\n${passed} passed`)
