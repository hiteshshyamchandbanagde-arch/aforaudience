// GEN-2612-013 - self-tests for src/lib/install-prompt.ts.
//   npx tsx scripts/install-prompt.test.ts
import assert from 'node:assert/strict'
import { PROMPT_DISMISS_MS, detectPlatform, parseDismissedAt, promptStep, type PromptEnv, type PromptPermission, type PromptPlatform } from '../src/lib/install-prompt'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const NOW = 1_800_000_000_000
const env = (o: Partial<PromptEnv>): PromptEnv => ({
  signedIn: true, platform: 'desktop', installed: false, canInstall: false, permission: 'default', dismissedAt: null, now: NOW, ...o,
})

test('signed out: never', () => {
  for (const platform of ['ios', 'android', 'desktop'] as PromptPlatform[]) assert.equal(promptStep(env({ signedIn: false, platform })), 'none')
})

test('iPhone not installed: steps sheet, whatever the permission', () => {
  for (const permission of ['default', 'granted', 'denied', 'unsupported'] as PromptPermission[]) {
    assert.equal(promptStep(env({ platform: 'ios', permission })), 'ios-steps')
  }
})
test('iPhone installed: notifications only while undecided', () => {
  assert.equal(promptStep(env({ platform: 'ios', installed: true, permission: 'default' })), 'notifications')
  assert.equal(promptStep(env({ platform: 'ios', installed: true, permission: 'granted' })), 'none')
  assert.equal(promptStep(env({ platform: 'ios', installed: true, permission: 'denied' })), 'none')
})

test('Android with beforeinstallprompt, not installed: Install', () => {
  assert.equal(promptStep(env({ platform: 'android', canInstall: true })), 'android-install')
  assert.equal(promptStep(env({ platform: 'android', canInstall: true, permission: 'granted' })), 'android-install')
})
test('Android without the event: falls through to notifications', () => {
  assert.equal(promptStep(env({ platform: 'android', canInstall: false })), 'notifications')
  assert.equal(promptStep(env({ platform: 'android', canInstall: false, permission: 'granted' })), 'none')
})
test('Android installed: notifications while undecided, never Install', () => {
  assert.equal(promptStep(env({ platform: 'android', installed: true, canInstall: true })), 'notifications')
  assert.equal(promptStep(env({ platform: 'android', installed: true, permission: 'granted' })), 'none')
})

test('desktop: notifications while undecided, else nothing (no install step)', () => {
  assert.equal(promptStep(env({ platform: 'desktop', canInstall: true })), 'notifications')
  assert.equal(promptStep(env({ platform: 'desktop', permission: 'granted' })), 'none')
  assert.equal(promptStep(env({ platform: 'desktop', permission: 'denied' })), 'none')
  assert.equal(promptStep(env({ platform: 'desktop', permission: 'unsupported' })), 'none')
})

test('installed + granted: never shown, on any platform', () => {
  for (const platform of ['ios', 'android', 'desktop'] as PromptPlatform[]) {
    assert.equal(promptStep(env({ platform, installed: true, canInstall: true, permission: 'granted' })), 'none')
  }
})

test('"Not now" hides everything for 7 days, then it comes back', () => {
  for (const o of [{ platform: 'ios' as const }, { platform: 'android' as const, canInstall: true }, { platform: 'desktop' as const }]) {
    assert.equal(promptStep(env({ ...o, dismissedAt: NOW - 1000 })), 'none')
    assert.equal(promptStep(env({ ...o, dismissedAt: NOW - PROMPT_DISMISS_MS + 1 })), 'none')
    assert.notEqual(promptStep(env({ ...o, dismissedAt: NOW - PROMPT_DISMISS_MS })), 'none')
  }
})
test('a dismissal time in the future (clock change) does not hide it forever', () => {
  assert.equal(promptStep(env({ dismissedAt: NOW + 60_000 })), 'notifications')
})

test('detectPlatform', () => {
  assert.equal(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) Safari/604.1'), 'ios')
  assert.equal(detectPlatform('Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X)'), 'ios')
  assert.equal(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5), 'ios')
  assert.equal(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 0), 'desktop')
  assert.equal(detectPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile'), 'android')
  assert.equal(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120'), 'desktop')
  assert.equal(detectPlatform(''), 'desktop')
})

test('parseDismissedAt', () => {
  assert.equal(parseDismissedAt(null), null)
  assert.equal(parseDismissedAt(''), null)
  assert.equal(parseDismissedAt('abc'), null)
  assert.equal(parseDismissedAt('-5'), null)
  assert.equal(parseDismissedAt(String(NOW)), NOW)
})

console.log(`\n${passed} passed`)
