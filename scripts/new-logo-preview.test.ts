// New-logo switch (Hitesh, 6 Dec 2026; DEFAULT ON since 13 Dec 2026):
// ON by default, ?newlogo=0 sets cookie afa_newlogo=0 (old-logo fallback),
// ?newlogo=1 clears it; the intro
// never plays under automation unless the URL has intro=force. Run with:
//
//   npx tsx scripts/new-logo-preview.test.ts
//
// Fails on origin/qa (src/lib/new-logo-preview.ts does not exist there).
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import {
  NEW_LOGO_ASSETS,
  NEW_LOGO_COOKIE,
  NEW_LOGO_MAX_AGE_S,
  isIntroForced,
  isNewLogoOn,
  newLogoCookieString,
  parseNewLogoParam,
  readNewLogoOffCookie,
  NEW_LOGO_ON_INLINE_JS,
  shouldShowLogoIntro,
  LOGO_INTRO_SEQUENCE_MS,
  LOGO_INTRO_FADE_MS,
  LOGO_INTRO_HARD_CAP_MS,
  LOGO_INTRO_REDUCED_HOLD_MS,
  logoIntroVersion,
  logoIntroCloseAfterMs,
  LOGO_INTRO_SOUND_SRC,
  LOGO_INTRO_SOUND_KEY,
  LOGO_INTRO_SOUND_MAX_BYTES,
  LOGO_INTRO_SOUND_WAIT_MS,
  LOGO_INTRO_SOUND_MAX_DRIFT_MS,
  parseLogoIntroSound,
} from '../src/lib/new-logo-preview'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('cookie name and 30-day lifetime', () => {
  assert.equal(NEW_LOGO_COOKIE, 'afa_newlogo')
  assert.equal(NEW_LOGO_MAX_AGE_S, 2592000)
})

test('parseNewLogoParam reads ?newlogo=1 / 0 and ignores everything else', () => {
  assert.equal(parseNewLogoParam('?newlogo=1'), 'on')
  assert.equal(parseNewLogoParam('?a=2&newlogo=1&b=3'), 'on')
  assert.equal(parseNewLogoParam('https://x.test/events?newlogo=0'), 'off')
  assert.equal(parseNewLogoParam('?newlogo=0&intro=force'), 'off')
  for (const s of ['', '?', '?newlogo', '?newlogo=', '?newlogo=true', '?newlogo=2', '?xnewlogo=1', null, undefined]) {
    assert.equal(parseNewLogoParam(s), null, String(s))
  }
})

test('readNewLogoOffCookie needs exactly afa_newlogo=0', () => {
  assert.equal(readNewLogoOffCookie('afa_newlogo=0'), true)
  assert.equal(readNewLogoOffCookie('a=b; afa_newlogo=0; c=d'), true)
  assert.equal(readNewLogoOffCookie('afa_newlogo=1'), false)
  assert.equal(readNewLogoOffCookie('afa_newlogo='), false)
  assert.equal(readNewLogoOffCookie('x_afa_newlogo=0'), false)
  assert.equal(readNewLogoOffCookie('afa_newlogo=00'), false)
  assert.equal(readNewLogoOffCookie(''), false)
  assert.equal(readNewLogoOffCookie(null), false)
})

test('cookie strings: ?newlogo=0 sets afa_newlogo=0 for 30 days on path /, ?newlogo=1 clears', () => {
  const off = newLogoCookieString('off')
  assert.match(off, /^afa_newlogo=0;/)
  assert.match(off, /path=\//)
  assert.match(off, /max-age=2592000/)
  assert.equal(readNewLogoOffCookie(off.split(';')[0]), true)
  const on = newLogoCookieString('on')
  assert.match(on, /^afa_newlogo=;/)
  assert.match(on, /path=\//)
  assert.match(on, /max-age=0/)
  assert.equal(readNewLogoOffCookie(on.split(';')[0]), false)
})

test('ON by default (13 Dec 2026: arch-A logo is the default)', () => {
  assert.equal(isNewLogoOn('', ''), true)
  assert.equal(isNewLogoOn(null, null), true)
  assert.equal(isNewLogoOn('session=abc', '?q=jazz'), true)
  // a leftover preview cookie from before the switch keeps it ON
  assert.equal(isNewLogoOn('afa_newlogo=1', ''), true)
})

test('?newlogo=0 / cookie afa_newlogo=0 fall back to the old logo; URL wins over the cookie', () => {
  assert.equal(isNewLogoOn('', '?newlogo=0'), false)
  assert.equal(isNewLogoOn('afa_newlogo=0', ''), false)
  assert.equal(isNewLogoOn('a=1; afa_newlogo=0', '?q=1'), false)
  assert.equal(isNewLogoOn('afa_newlogo=0', '?newlogo=1'), true)
  assert.equal(isNewLogoOn('', '?newlogo=1'), true)
})

test('inline layout rule (NEW_LOGO_ON_INLINE_JS) agrees with isNewLogoOn', () => {
  const cookies = ['', 'session=abc', 'afa_newlogo=0', 'a=b; afa_newlogo=0; c=d', 'afa_newlogo=1', 'afa_newlogo=', 'x_afa_newlogo=0', 'afa_newlogo=00']
  const searches = ['', '?q=jazz', '?newlogo=0', '?newlogo=1', '?a=1&newlogo=0', '?newlogo=0&intro=force', '?newlogo=10', '?newlogo=2', '?xnewlogo=0']
  for (const cookie of cookies) {
    for (const search of searches) {
      const got = runInNewContext(NEW_LOGO_ON_INLINE_JS, { location: { search }, document: { cookie } })
      assert.equal(got, isNewLogoOn(cookie, search), `cookie=${JSON.stringify(cookie)} search=${JSON.stringify(search)}`)
    }
  }
})

test('layout.tsx: both inline scripts use the one shared rule', () => {
  const src = readFileSync('src/app/layout.tsx', 'utf8')
  assert.equal(src.split('${NEW_LOGO_ON_INLINE_JS}').length - 1, 2, 'splash script + logo cover script')
  assert.ok(!/afa_newlogo=1/.test(src), 'no old OFF-by-default cookie regex left')
})

test('NewLogoProvider renders ON on the server (default) and keeps the param -> cookie step', () => {
  const src = readFileSync('src/components/brand/NewLogoProvider.tsx', 'utf8')
  assert.ok(src.includes('const serverOn = () => true'), 'server snapshot is ON')
  assert.ok(src.includes('useSyncExternalStore(noopSubscribe, readOn, serverOn)'))
  assert.ok(src.includes('createContext(true)'), 'context default is ON')
  assert.ok(src.includes('document.cookie = newLogoCookieString(p)'), '?newlogo=0/1 is stored')
})

test('intro=force is read from the URL', () => {
  assert.equal(isIntroForced('?newlogo=1&intro=force'), true)
  assert.equal(isIntroForced('?intro=1'), false)
  assert.equal(isIntroForced(''), false)
  assert.equal(isIntroForced(null), false)
})

test('intro: only when ON, once per session (unchanged)', () => {
  const base = { webdriver: false, search: '', seenThisSession: false }
  assert.equal(shouldShowLogoIntro({ ...base, on: false }), false)
  assert.equal(shouldShowLogoIntro({ ...base, on: true }), true)
  assert.equal(shouldShowLogoIntro({ ...base, on: true, seenThisSession: true }), false)
})

test('intro: webdriver guard, unless intro=force', () => {
  const base = { on: true, seenThisSession: false }
  assert.equal(shouldShowLogoIntro({ ...base, webdriver: true, search: '?newlogo=1' }), false)
  assert.equal(shouldShowLogoIntro({ ...base, webdriver: true, search: '?newlogo=1&intro=force' }), true)
  // forced also replays after it was seen (so the e2e can always see it)
  assert.equal(shouldShowLogoIntro({ on: true, seenThisSession: true, webdriver: true, search: '?intro=force' }), true)
  // but never with the preview OFF, even when forced
  assert.equal(shouldShowLogoIntro({ on: false, seenThisSession: false, webdriver: true, search: '?intro=force' }), false)
})

test('round 2: mark is 1.6em (header spot 2.1em, #811) without growing the line box', () => {
  const src = readFileSync('src/components/brand/NewLogoMark.tsx', 'utf8')
  // Non-header spots keep 1.6em; spot="header" uses 2.1em (#811 header lockup).
  assert.ok(src.includes('height: header ? "2.1em" : "1.6em"'), 'header 2.1em, other spots 1.6em')
  assert.ok(!src.includes('"1.3em"'), 'the old 1.3em size never comes back')
  // Negative block margins keep the margin box small, so the header height
  // and the wordmark baseline do not move: -0.15em normally, -0.4em in the header.
  assert.ok(src.includes('marginBlock: header ? "-0.4em" : "-0.15em"'), 'negative block margin keeps the header height')
  assert.ok(src.includes('verticalAlign: "-0.3em"'), 'both spots keep verticalAlign -0.3em')
  assert.ok(!/verticalAlign:\s*header/.test(src), 'verticalAlign is not split per spot')
})

test('13 Dec default: src/proxy.ts no longer rewrites browser icons (default files are the new art)', () => {
  const src = readFileSync('src/proxy.ts', 'utf8')
  assert.ok(!src.includes('new-logo-preview'), 'proxy does not import the new-logo switch')
  assert.ok(!src.includes('NEW_LOGO_COOKIE'), 'no cookie-based icon rewrite')
  const matcher = src.match(/matcher:\s*\[([\s\S]*?)\]/)![1]
  for (const p of ['/favicon.ico', '/icon.svg', '/favicon-16x16.png', '/favicon-32x32.png', '/apple-touch-icon.png']) {
    assert.ok(!matcher.includes(`"${p}"`), `${p} not in the proxy matcher`)
  }
  // The root layout must not read cookies (that would make every page dynamic).
  assert.ok(!/\bcookies\(\)/.test(readFileSync('src/app/layout.tsx', 'utf8')), 'layout.tsx must not call cookies()')
})

test('round 2: every in-app wordmark carries the v2 mark (renders nothing when OFF)', () => {
  const spots: Array<[string, string, number]> = [
    ['src/components/SiteNav.tsx', '<NewLogoMark spot="header" />', 1],
    ['src/components/HomeHeader.tsx', '<NewLogoMark spot="header" />', 1],
    ['src/components/mobile/MobileTopBar.tsx', '<NewLogoMark spot="header" />', 1],
    ['src/app/HomePageClient.tsx', '<NewLogoMark spot="footer" />', 1],
    ['src/app/(auth)/login/page.tsx', '<NewLogoMark spot="login" />', 1],
    ['src/app/(auth)/register/RegisterForm.tsx', '<NewLogoMark spot="register" />', 2],
    ['src/app/(auth)/register/SignupsSoon.tsx', '<NewLogoMark spot="register" />', 1],
    ['src/app/(auth)/forgot-password/page.tsx', '<NewLogoMark spot="forgot-password" />', 1],
    ['src/app/(auth)/reset-password/page.tsx', '<NewLogoMark spot="reset-password" />', 1],
    ['src/app/(auth)/verify-email/page.tsx', '<NewLogoMark spot="verify-email" />', 1],
    ['src/components/AuthBrandPanel.tsx', '<NewLogoMark spot="auth-panel" />', 1],
    ['src/components/LaunchHoldingPage.tsx', '<NewLogoMark spot="launching-soon" />', 1],
  ]
  for (const [file, tag, n] of spots) {
    const src = readFileSync(file, 'utf8')
    assert.equal(src.split(tag).length - 1, n, `${file}: ${tag} x${n}`)
    // one mark per wordmark in that file; the three headers render the
    // wordmark through <BrandWordmark> since #811 (header lockup).
    const wordmark = tag.includes('spot="header"') ? '<BrandWordmark' : 'A</span>forAudience'
    assert.equal(src.split(wordmark).length - 1, n, `${file}: wordmark count`)
  }
  const bw = readFileSync('src/components/brand/BrandWordmark.tsx', 'utf8')
  assert.equal(bw.split('A</span>forAudience').length - 1, 1, 'BrandWordmark renders the wordmark once')
  // BUG-2612-051 (21 Dec, Hitesh's ticket): posters now show the header's
  // v2 mark (was "posters keep the current mark" until ~5 Jan).
  assert.match(readFileSync('src/app/api/posters/poster-logo.tsx', 'utf8'), /NEW_LOGO_ASSETS\.mark512/)
})

// House lights down (Hitesh, 12 Dec): the phone curtain is gone.
test('intro versions: phone plays spotlight, desktop plays open (no curtain)', () => {
  assert.equal(logoIntroVersion(true), 'spotlight')
  assert.equal(logoIntroVersion(false), 'open')
})

// Gemini reference match (Hitesh, 12 Dec 16:31): lit theatre, lights down,
// gold outline, fill, ring, wordmark, birds.
test('intro sequence is in order: lit theatre, dark stage, outline, ring, fill, words, birds, lockup', () => {
  const q = LOGO_INTRO_SEQUENCE_MS
  const steps = [0, q.litEnd, q.darkDone, q.outlineDone, q.ringStart, q.colourDone, q.wordsStart, q.birds, q.lockupDone]
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1], `step ${i} after step ${i - 1}`)
  assert.deepEqual(steps, [0, 600, 1000, 1300, 1400, 1600, 1800, 2200, 2600])
})

test('intro backdrops are the reference clean plates, shipped under public/brand/v2', () => {
  for (const src of [NEW_LOGO_ASSETS.theatreLit, NEW_LOGO_ASSETS.stageDark]) {
    assert.match(src, /^\/brand\/v2\/intro-.+\.webp$/)
    assert.ok(existsSync(`public${src}`), `${src} exists`)
  }
})

test('intro is gone by about 3 s on both versions, hard cap stays <= 4.6 s', () => {
  for (const v of ['spotlight', 'open'] as const) {
    const gone = logoIntroCloseAfterMs(v, false) + LOGO_INTRO_FADE_MS
    assert.ok(gone <= 3000, `${v}: overlay gone at ${gone} ms`)
    assert.ok(logoIntroCloseAfterMs(v, false) >= LOGO_INTRO_SEQUENCE_MS.lockupDone, `${v}: lockup finished before the fade`)
  }
  assert.ok(LOGO_INTRO_HARD_CAP_MS <= 4600)
  assert.ok(LOGO_INTRO_HARD_CAP_MS + LOGO_INTRO_FADE_MS <= 5000, 'never blocks the page for more than 5 s')
})

test('reduced motion: the finished lockup for ~1 s on both versions', () => {
  assert.equal(LOGO_INTRO_REDUCED_HOLD_MS, 1000)
  assert.equal(logoIntroCloseAfterMs('spotlight', true), 1000)
  assert.equal(logoIntroCloseAfterMs('open', true), 1000)
})

// Intro sound (GEN-2612-003, Hitesh 15 Dec 2026).
test('intro sound: audio time = animation time, tap waits <= 800 ms for audio, drift > 80 ms corrected', () => {
  assert.equal(LOGO_INTRO_SOUND_WAIT_MS, 800)
  assert.equal(LOGO_INTRO_SOUND_MAX_DRIFT_MS, 80)
  // The offset helper is gone: the asset is cut to the intro's own timeline.
  assert.ok(!readFileSync('src/lib/new-logo-preview.ts', 'utf8').includes('logoIntroSoundOffsetMs'))
})

test('intro sound stored choice: only "on" is on (missing / off / junk -> off)', () => {
  assert.equal(LOGO_INTRO_SOUND_KEY, 'afa_logo_intro_sound')
  assert.equal(parseLogoIntroSound('on'), 'on')
  for (const v of [null, undefined, '', 'off', 'ON', 'true', '1', ' on', 'junk']) {
    assert.equal(parseLogoIntroSound(v), 'off', String(v))
  }
})

test('intro sound file exists under public/brand/v2 and is <= 50 KB', () => {
  assert.equal(LOGO_INTRO_SOUND_SRC, '/brand/v2/intro-sound.mp3')
  const bytes = readFileSync(`public${LOGO_INTRO_SOUND_SRC}`).length
  assert.ok(bytes > 0 && bytes <= LOGO_INTRO_SOUND_MAX_BYTES, `${bytes} bytes`)
  assert.equal(LOGO_INTRO_SOUND_MAX_BYTES, 51200)
})

console.log(`\n${passed} passed`)
