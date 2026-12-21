// BUG-2612-048 - after a sign-out / account switch on one phone the
// device's PushSubscription row stayed with the previous user, so the new
// user's pushes never arrived. Regression shape: on origin/qa
// src/lib/push-owner.ts does not exist and sign-out never releases the
// endpoint, so this fails; on the branch it passes.
//
//   npx tsx scripts/push-owner.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decideEndpointOwner, mayReleaseEndpoint } from '../src/lib/push-owner'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('new endpoint -> created for the current user', () => {
  assert.deepEqual(decideEndpointOwner(null, 'B'), { action: 'create', userId: 'B' })
  assert.deepEqual(decideEndpointOwner(undefined, 'B'), { action: 'create', userId: 'B' })
  assert.deepEqual(decideEndpointOwner('', 'B'), { action: 'create', userId: 'B' })
})

test('endpoint owned by A, B registers -> moved to B', () => {
  assert.deepEqual(decideEndpointOwner('A', 'B'), { action: 'reassign', fromUserId: 'A', userId: 'B' })
})

test('endpoint already owned by the current user -> refresh, same owner', () => {
  assert.deepEqual(decideEndpointOwner('B', 'B'), { action: 'refresh', userId: 'B' })
})

test('only the owner may release an endpoint', () => {
  assert.equal(mayReleaseEndpoint('A', 'A'), true)
  assert.equal(mayReleaseEndpoint('A', 'B'), false)
  assert.equal(mayReleaseEndpoint(null, 'B'), false)
})

test('subscribe route uses the decision and moves the row (userId in update)', () => {
  const src = readFileSync('src/app/api/push/subscribe/route.ts', 'utf8')
  assert.match(src, /decideEndpointOwner/)
  assert.match(src, /update:\s*\{[\s\S]*?userId:/)
})

test('sign-out releases this device\'s subscription server-side before the session ends', () => {
  const src = readFileSync('src/lib/sw-cache.ts', 'utf8')
  const release = src.indexOf('releasePushSubscription(')
  const signOut = src.lastIndexOf('signOut(')
  assert.ok(release > 0, 'signOutAndClearCache must call releasePushSubscription')
  assert.ok(release < signOut, 'release must happen before signOut')
  const client = readFileSync('src/lib/push-subscribe.ts', 'utf8')
  assert.match(client, /export async function releasePushSubscription/)
  assert.match(client, /method:\s*'DELETE'/)
})

test('a signed-in app load with permission granted re-links the endpoint (global, not one page)', () => {
  const src = readFileSync('src/components/SessionGuard.tsx', 'utf8')
  assert.match(src, /relinkPushSubscription/)
  const client = readFileSync('src/lib/push-subscribe.ts', 'utf8')
  assert.match(client, /Notification\.permission\s*!==\s*'granted'/)
})

console.log(`\n${passed} passed`)
