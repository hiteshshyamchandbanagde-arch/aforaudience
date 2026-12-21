// BUG-2612-035 - self-tests for src/lib/confirm-action-copy.ts (the copy of
// the approve / reject / accept / decline confirm dialogs). Run with tsx:
//
//   npx tsx scripts/confirm-action-copy.test.ts
import assert from 'node:assert/strict'
import {
  adminApprovalConfirm,
  adminGenreConfirm,
  adminNoteConfirm,
  fillTemplate,
  isDestructiveAction,
  localisedConfirm,
  possessive,
} from '../src/lib/confirm-action-copy'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('admin approve names the applicant and the role', () => {
  assert.deepEqual(adminApprovalConfirm('approve', 'Poonam', 'Venue Owner'), {
    title: "Approve Poonam's Venue Owner application?",
    confirmLabel: 'Approve',
    destructive: false,
  })
})

test('admin reject is destructive', () => {
  const c = adminApprovalConfirm('reject', ' Ravi ', 'Organiser')
  assert.equal(c.title, "Reject Ravi's Organiser application?")
  assert.equal(c.confirmLabel, 'Reject')
  assert.equal(c.destructive, true)
})

test('possessive handles names ending in s and blanks', () => {
  assert.equal(possessive('James'), "James'")
  assert.equal(possessive(''), 'this')
  assert.equal(possessive(null), 'this')
  assert.equal(adminApprovalConfirm('approve', null, 'Organiser').title, 'Approve this Organiser application?')
})

test('note and genre titles quote the target', () => {
  assert.equal(adminNoteConfirm('reject', 'Radhe Open Mic Jan').title, "Reject note on 'Radhe Open Mic Jan'?")
  assert.equal(adminNoteConfirm('approve', 'X').destructive, false)
  assert.equal(adminGenreConfirm('approve', ' Qawwali ').title, "Approve the genre 'Qawwali'?")
})

test('destructive = reject / decline only', () => {
  assert.equal(isDestructiveAction('approve'), false)
  assert.equal(isDestructiveAction('accept'), false)
  assert.equal(isDestructiveAction('reject'), true)
  assert.equal(isDestructiveAction('decline'), true)
})

test('localised template fills name and date, leaves unknown placeholders', () => {
  const c = localisedConfirm('decline', "Decline {name}'s request for {date}?", { name: 'Mausami', date: '28 Dec' }, 'Decline')
  assert.deepEqual(c, { title: "Decline Mausami's request for 28 Dec?", confirmLabel: 'Decline', destructive: true })
  assert.equal(fillTemplate('{a} {b}', { a: 'x' }), 'x {b}')
})

console.log(`\n${passed} passed`)
