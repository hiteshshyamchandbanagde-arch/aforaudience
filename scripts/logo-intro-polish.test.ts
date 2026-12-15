// Logo intro polish (GEN-2612-003, Hitesh 15 Dec 2026). Run with:
//
//   npx tsx scripts/logo-intro-polish.test.ts
//
// 1. The gold draw reveals the whole arch (both inner feet): the draw
//    keyframe ends at 360deg (it ended at 262deg, leaving an 84deg wedge
//    at the bottom hidden), and the start state still hides everything.
// 2. The stage fades in from black: the lit theatre is hidden before play
//    and fades 0 -> 1 over 0.3 s, then the house lights go down at 0.6 s.
// 3. The installed app's launch screen is --afa-surface-inverse.
// 4. The dark status bar during the intro: the cover script's own
//    theme-color meta, first in <head>, removed again.
// Fails on origin/qa and on 969a51d (all four are new).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { APP_CHROME_TOKENS } from '../src/lib/design-tokens'
import {
  LOGO_INTRO_THEME_ATTR,
  LOGO_INTRO_THEME_OFF_INLINE_JS,
  LOGO_INTRO_THEME_ON_INLINE_JS,
  clearLogoIntroThemeColor,
  setLogoIntroThemeColor,
} from '../src/lib/new-logo-preview'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const css = readFileSync('src/components/brand/logoStage.module.css', 'utf8')
const deg = (re: RegExp, what: string) => {
  const m = re.exec(css)
  assert.ok(m, what)
  return Number(m[1])
}

test('1. the gold draw ends at 360deg: the whole arch, inner feet included', () => {
  assert.equal(deg(/@keyframes draw \{ to \{ --afa-logo-a: (-?\d+)deg; \} \}/, 'draw keyframe'), 360)
  // The mask: opaque up to --afa-logo-a, transparent from --afa-logo-a + W.
  const w = deg(/\.gold \{\s*-webkit-mask: conic-gradient\([^;]*transparent calc\(var\(--afa-logo-a\) \+ (\d+)deg\)\);/, 'gold mask edge width')
  const start = deg(/@property --afa-logo-a \{[^}]*initial-value: (-?\d+)deg;/, '@property initial value')
  assert.ok(start + w <= 0, `start state hides everything (${start} + ${w} <= 0)`)
  // Same 1.0-1.3 s window as before.
  assert.match(css, /\.play \.gold \{ animation: draw 0\.3s [^;]* 1s forwards; \}/)
})

test('2. the lit theatre is hidden before play and fades in over 0.3 s, lights down at 0.6 s as before', () => {
  const haze = /\n\.haze \{([^}]*)\}/.exec(css)
  assert.ok(haze, '.haze rule')
  assert.match(haze[1], /opacity: 0;/)
  assert.match(css, /\.play \.haze \{ animation: hazein 0\.3s ease-out both, lightsdown 0\.4s ease-in 0\.6s forwards; \}/)
  assert.match(css, /@keyframes hazein \{\s*from \{ opacity: 0; \}\s*to \{ opacity: 1; \}\s*\}/)
  // Reduced motion unchanged: the finished lockup, lit theatre off.
  assert.match(css, /\.haze \{ opacity: 0 !important; \}/)
  // The stage under it is the same colour as the pre-hydration cover.
  assert.match(css, /\n\.stage \{[^}]*background: var\(--afa-surface-inverse\);/)
  assert.match(readFileSync('src/app/layout.tsx', 'utf8'), /id="afa-logo-cover"[^>]*background:var\(--afa-surface-inverse\)/)
})

test('3. manifest background_color (launch screen) resolves --afa-surface-inverse; theme stays --afa-fill-solid', () => {
  assert.equal(APP_CHROME_TOKENS.background, '--afa-surface-inverse')
  assert.equal(APP_CHROME_TOKENS.theme, '--afa-fill-solid')
  const server = readFileSync('src/lib/design-tokens.server.ts', 'utf8')
  const fn = /export async function appChromeColors\(\)[\s\S]*?\n\}/.exec(server)
  assert.ok(fn, 'appChromeColors')
  assert.match(fn[0], /APP_CHROME_TOKENS\.background/)
  assert.ok(!/--afa-/.test(fn[0]), 'no token literal in appChromeColors (keys come from APP_CHROME_TOKENS)')
  assert.match(readFileSync('src/app/manifest.ts', 'utf8'), /background_color: chrome\.background/)
})

// A tiny DOM: enough for the inline scripts (head with children, meta elements).
type El = { tag: string; attrs: Record<string, string>; parentNode: Parent | null; setAttribute(k: string, v: string): void; getAttribute(k: string): string | null; remove(): void }
type Parent = { children: El[]; firstChild: El | null; insertBefore(n: El, ref: El | null): void; removeChild(n: El): void; querySelector(sel: string): El | null }
function makeDom(metas: string[]) {
  const matches = (el: El, sel: string) => {
    if (sel === `meta[${LOGO_INTRO_THEME_ATTR}]`) return el.tag === 'meta' && LOGO_INTRO_THEME_ATTR in el.attrs
    if (sel === 'meta[name="theme-color"]') return el.tag === 'meta' && el.attrs.name === 'theme-color'
    throw new Error(`selector not supported: ${sel}`)
  }
  const el = (tag: string): El => ({
    tag,
    attrs: {},
    parentNode: null,
    setAttribute(k, v) {
      this.attrs[k] = v
    },
    getAttribute(k) {
      return k in this.attrs ? this.attrs[k] : null
    },
    remove() {
      this.parentNode?.removeChild(this)
    },
  })
  const head: Parent = {
    children: [],
    get firstChild() {
      return this.children[0] ?? null
    },
    insertBefore(n, ref) {
      n.parentNode = head
      const i = ref ? this.children.indexOf(ref) : -1
      if (i < 0) this.children.push(n)
      else this.children.splice(i, 0, n)
    },
    removeChild(n) {
      this.children = this.children.filter((c) => c !== n)
      n.parentNode = null
    },
    querySelector(sel) {
      return this.children.find((c) => matches(c, sel)) ?? null
    },
  }
  const title = el('title')
  head.insertBefore(title, null)
  for (const content of metas) {
    const m = el('meta')
    m.setAttribute('name', 'theme-color')
    m.setAttribute('content', content)
    head.insertBefore(m, null)
  }
  const document = {
    head,
    createElement: el,
    querySelectorAll: (sel: string) => {
      const list = head.children.filter((c) => matches(c, sel))
      return Object.assign(list, { length: list.length })
    },
  }
  // The browser uses the first theme-color meta in tree order.
  const effective = () => head.querySelector('meta[name="theme-color"]')?.attrs.content ?? null
  return { document, head, effective }
}
const DARK = 'rgb(10, 10, 10)'
const ORANGE = '#c8441a'
const on = (dom: ReturnType<typeof makeDom>, bg: string) =>
  runInNewContext(`${LOGO_INTRO_THEME_ON_INLINE_JS}(cover)`, { document: dom.document, cover: {}, getComputedStyle: () => ({ backgroundColor: bg }) })
const off = (dom: ReturnType<typeof makeDom>) => runInNewContext(`${LOGO_INTRO_THEME_OFF_INLINE_JS}()`, { document: dom.document })

test('4. the cover script makes the status bar the cover colour, and taking it out restores the previous value', () => {
  for (const metas of [[ORANGE], [ORANGE, '#123456'], []]) {
    const dom = makeDom(metas)
    const before = dom.effective()
    on(dom, DARK)
    assert.equal(dom.effective(), DARK, `dark while the intro shows (${metas.length} metas)`)
    on(dom, DARK)
    assert.equal(dom.document.querySelectorAll(`meta[${LOGO_INTRO_THEME_ATTR}]`).length, 1, 'set once')
    off(dom)
    assert.equal(dom.effective(), before, `back to the previous value (${metas.length} metas)`)
    assert.equal(dom.head.children.length, metas.length + 1, "Next's own metas untouched")
    // The client-side clear (LogoIntro) does the same.
    on(dom, DARK)
    clearLogoIntroThemeColor(dom.document as unknown as Document)
    assert.equal(dom.effective(), before)
  }
  // Next re-renders its own meta while the intro shows: ours stays first
  // until removed, then whatever Next has now is the colour.
  const dom = makeDom([ORANGE])
  on(dom, DARK)
  const next = dom.head.children.find((c) => c.attrs.content === ORANGE)!
  next.setAttribute('content', '#00aa00')
  off(dom)
  assert.equal(dom.effective(), '#00aa00')
})

test('4. no colour from the token (transparent) leaves the status bar alone', () => {
  for (const bg of ['', 'transparent', 'rgba(0, 0, 0, 0)']) {
    const dom = makeDom([ORANGE])
    on(dom, bg)
    assert.equal(dom.effective(), ORANGE, JSON.stringify(bg))
  }
})

test('4. the client setter (LogoIntro remount) follows the same rules as the cover script', () => {
  for (const metas of [[ORANGE], [ORANGE, '#123456'], []]) {
    for (const bg of [DARK, '', 'transparent', 'rgba(0, 0, 0, 0)']) {
      const a = makeDom(metas)
      const b = makeDom(metas)
      on(a, bg)
      setLogoIntroThemeColor(b.document as unknown as Document, bg)
      setLogoIntroThemeColor(b.document as unknown as Document, bg)
      assert.deepEqual(b.head.children.map((c) => c.attrs), a.head.children.map((c) => c.attrs), `${metas.length} metas, ${JSON.stringify(bg)}`)
    }
  }
})

test('4. wiring: cover script sets it and its 5 s fallback restores it; LogoIntro clears it on fade, unmount and "no intro"', () => {
  const layout = readFileSync('src/app/layout.tsx', 'utf8')
  assert.match(layout, /c\.style\.display='block';\$\{LOGO_INTRO_THEME_ON_INLINE_JS\}\(c\);/)
  assert.match(layout, /setTimeout\(function\(\)\{if\(c\.style\.display!=='none'\)\{c\.style\.display='none';\$\{LOGO_INTRO_THEME_OFF_INLINE_JS\}\(\)\}\},5000\)/)
  const intro = readFileSync('src/components/brand/LogoIntro.tsx', 'utf8')
  assert.equal(intro.split('clearLogoIntroThemeColor(document)').length - 1, 3, 'close(), "no intro", unmount')
  assert.match(intro, /if \(!closing\.current\) darkStatusBar\(\)/)
  assert.match(intro, /closing\.current = true\s*\/\/[^\n]*\n\s*clearLogoIntroThemeColor\(document\)\s*setPhase\("out"\)/)
  // No hex in the helpers: the colour is the cover's computed token.
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(LOGO_INTRO_THEME_ON_INLINE_JS))
})

console.log(`\n${passed} passed`)
