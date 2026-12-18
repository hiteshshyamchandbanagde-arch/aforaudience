// BUG-2609-076 part 1 - the brand is written "AforAudience". Run with tsx:
//
//   npx tsx scripts/brand-name.test.ts
//
// The bug: the browser tab read "A for Audience — ..." while the logo,
// manifest short_name and app name read "AforAudience". The root layout
// now holds the default title plus a "%s · AforAudience" template, child
// pages set short titles (no brand or tagline repeat) and the manifest
// name is the bare brand. This scans user-visible source for the spaced
// spelling (whole-line comments are skipped).
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ROOT = path.join(__dirname, '..')
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx?|json|html)$/.test(name)) out.push(p)
  }
  return out
}

test('no "A for Audience" spelling in src/ or public/ (outside comments)', () => {
  const hits: string[] = []
  for (const dir of ['src', 'public']) {
    for (const file of walk(path.join(ROOT, dir))) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        const t = line.trim()
        if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return
        if (/A for Audience/.test(line)) hits.push(`${path.relative(ROOT, file)}:${i + 1}`)
      })
    }
  }
  assert.deepEqual(hits, [])
})

test('root layout: default title and "%s · AforAudience" template', () => {
  const src = read('src/app/layout.tsx')
  assert.ok(src.includes('default: "AforAudience — Where Art Finds Its Crowd"'))
  assert.ok(src.includes('template: "%s · AforAudience"'))
})

test('child page titles do not repeat the brand (the template adds it)', () => {
  for (const p of ['contact', 'about', 'terms', 'refund-policy', 'privacy']) {
    const m = read(`src/app/${p}/page.tsx`).match(/^\s*title: "([^"]+)",/m)
    assert.ok(m, `${p}: no metadata title`)
    assert.ok(!m[1].includes('AforAudience'), `${p}: ${m[1]}`)
  }
})

test('event detail page sets its own title from the event', () => {
  const src = read('src/app/(public)/events/[id]/page.tsx')
  assert.ok(/export async function generateMetadata/.test(src))
  assert.ok(/title: event\.title/.test(src))
})

test('manifest name and short_name are both "AforAudience"', () => {
  const src = read('src/app/manifest.ts')
  assert.ok(src.includes("name: 'AforAudience',"))
  assert.ok(src.includes("short_name: 'AforAudience',"))
})

console.log(`\n${passed} passed`)
