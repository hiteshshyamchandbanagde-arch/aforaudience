// BUG-2612-006 - self-tests for src/lib/public-name.ts (the name shown to
// other users: never the private username when a display name exists).
//
//   npx tsx scripts/public-name.test.ts
import assert from 'node:assert/strict'
import { publicName } from '../src/lib/public-name'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('display name beats the private username', () => {
  assert.equal(publicName({ displayName: 'Poonam', name: 'poo_curtaincall' }), 'Poonam')
  assert.equal(publicName({ stageName: null, displayName: 'Dimpal', name: 'ArtistDec13003' }), 'Dimpal')
})

test('stage name beats display name', () => {
  assert.equal(publicName({ stageName: 'DJ Manisha', displayName: 'Manisha', name: 'manisha_01' }), 'DJ Manisha')
})

test('blank / whitespace display name falls through to the username', () => {
  assert.equal(publicName({ stageName: '', displayName: '   ', name: 'old_account' }), 'old_account')
  assert.equal(publicName({ displayName: null, name: 'old_account' }), 'old_account')
})

test('nothing set → fallback', () => {
  assert.equal(publicName({ name: '' }, 'Artist'), 'Artist')
  assert.equal(publicName(null, 'Artist'), 'Artist')
  assert.equal(publicName(undefined), '')
})

test('trims what it returns', () => {
  assert.equal(publicName({ displayName: '  Poonam ' }), 'Poonam')
})

console.log(`\n${passed} passed`)
