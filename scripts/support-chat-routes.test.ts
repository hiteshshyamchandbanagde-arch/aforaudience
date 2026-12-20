// BUG-2612-027 - self-tests for src/lib/support-chat-routes.ts (where the
// floating support chat button is not shown) and its wiring. Run with tsx:
//
//   npx tsx scripts/support-chat-routes.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { supportChatHiddenOn } from '../src/lib/support-chat-routes'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('hidden on sign-up, sign-in and phone verification', () => {
  for (const p of ['/register', '/register/', '/login', '/verify-phone', '/verify-phone/x']) {
    assert.equal(supportChatHiddenOn(p), true, p)
  }
})

test('still hidden where it already was', () => {
  for (const p of ['/checkout/abc', '/dashboard/messages', '/dashboard/messages/1', '/admin', '/auth/error']) {
    assert.equal(supportChatHiddenOn(p), true, p)
  }
})

test('shown on ordinary pages, incl. profile and look-alike paths', () => {
  for (const p of ['/', '/events', '/profile', '/dashboard/organiser', '/registered-events', '/login-help', null, undefined]) {
    assert.equal(supportChatHiddenOn(p as string), false, String(p))
  }
})

test('SupportWidget uses the shared rule', () => {
  const src = readFileSync('src/components/SupportWidget.tsx', 'utf8')
  assert.match(src, /supportChatHiddenOn\(pathname\)/)
})

test('welcome sequence hides the chat button via its marker', () => {
  const css = readFileSync('src/app/globals.css', 'utf8')
  assert.match(css, /body:has\(\[data-afa-welcome-sequence\]\) \.afa-support-chat-btn/)
  const ws = readFileSync('src/components/WelcomeSequence.tsx', 'utf8')
  assert.match(ws, /data-afa-welcome-sequence/)
})

test('profile reserves room under its last field for the chat button', () => {
  const src = readFileSync('src/app/profile/page.tsx', 'utf8')
  assert.match(src, /data-afa-chat-clearance/)
  const w = readFileSync('src/components/SupportWidget.tsx', 'utf8')
  assert.match(w, /\[data-afa-chat-clearance\]/)
})

console.log(`\n${passed} passed`)
