// B6 item 10 - the desktop dashboard's left menu is sticky under the site
// header and scrolls on its own. Run with:
//
//   npx tsx scripts/sticky-sidebar.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SITENAV_HEIGHT_VAR, STICKY_SIDEBAR_STYLE } from '../src/lib/sticky-sidebar'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('sidebar style: sticky under the header height, own scroll, never taller than the screen', () => {
  assert.equal(STICKY_SIDEBAR_STYLE.position, 'sticky')
  assert.equal(STICKY_SIDEBAR_STYLE.top, `var(${SITENAV_HEIGHT_VAR}, 0px)`)
  assert.equal(STICKY_SIDEBAR_STYLE.height, `calc(100vh - var(${SITENAV_HEIGHT_VAR}, 0px))`)
  assert.equal(STICKY_SIDEBAR_STYLE.overflowY, 'auto')
  assert.equal(STICKY_SIDEBAR_STYLE.alignSelf, 'flex-start')
})

test('DashboardShell applies it to the desktop aside', () => {
  const src = read('src/components/DashboardShell.tsx')
  assert.match(src, /data-afa-dashboard-sidebar/)
  assert.match(src, /\.\.\.STICKY_SIDEBAR_STYLE \}\}/)
})

test('SiteNav publishes its height', () => {
  const src = read('src/components/SiteNav.tsx')
  assert.match(src, /root\.style\.setProperty\(SITENAV_HEIGHT_VAR/)
  assert.match(src, /ref=\{navRef\}/)
})

console.log(`\n${passed} passed`)
