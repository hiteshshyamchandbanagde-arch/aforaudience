// New-logo icon set: scripts/gen-newlogo-icons.py writes public/brand/newmark/
// and (--default, since 13 Dec 2026) the same art to the standard icon
// filenames. This checks every file exists at the exact pixel size, the tile
// shapes (rounded any-purpose, full-bleed maskable), favicon.ico holds
// 16 + 32, and every default icon file is byte-identical to its newmark file.
//
//   npx tsx scripts/newlogo-icons.test.ts
//
// Fails on origin/qa (public/brand/newmark/ does not exist there).
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { NEW_LOGO_NEWMARK_ICONS } from '../src/lib/new-logo-preview'

const ROOT = join(__dirname, '..')
const DIR = join(ROOT, 'public', 'brand', 'newmark')

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

type Png = { width: number; height: number; px: (x: number, y: number) => [number, number, number, number] }

// Minimal PNG reader: 8-bit RGBA or RGB, non-interlaced (what Pillow writes
// for these files). Enough to read sizes and a few pixels, no dependency.
function readPng(file: string): Png {
  const buf = readFileSync(file)
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file}: not a PNG`)
  let off = 8
  let width = 0
  let height = 0
  let colorType = 0
  const idat: Buffer[] = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      assert.equal(data[8], 8, `${file}: bit depth`)
      colorType = data[9]
      assert.equal(data[12], 0, `${file}: interlaced`)
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    off += 12 + len
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0
  assert.ok(bpp, `${file}: colour type ${colorType} not RGBA/RGB`)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[y * stride + i - bpp] : 0
      const b = y > 0 ? out[(y - 1) * stride + i] : 0
      const c = y > 0 && i >= bpp ? out[(y - 1) * stride + i - bpp] : 0
      let v = line[i]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out[y * stride + i] = v & 0xff
    }
  }
  return {
    width,
    height,
    px: (x, y) => {
      const o = y * stride + x * bpp
      return [out[o], out[o + 1], out[o + 2], bpp === 4 ? out[o + 3] : 255]
    },
  }
}

const SIZES: Record<string, number> = {
  'favicon-16.png': 16,
  'favicon-32.png': 32,
  'apple-touch-icon.png': 180,
  'icon-192.png': 192,
  'icon-512.png': 512,
  'icon-maskable-192.png': 192,
  'icon-maskable-512.png': 512,
  'splash-mark-512.png': 512,
}
const TILE: [number, number, number, number] = [0x0a, 0x0a, 0x0a, 255]

test('every new-logo icon exists at its exact pixel size', () => {
  for (const [name, size] of Object.entries(SIZES)) {
    const f = join(DIR, name)
    assert.ok(existsSync(f), `missing public/brand/newmark/${name}`)
    const png = readPng(f)
    assert.deepEqual([png.width, png.height], [size, size], `${name} size`)
  }
  assert.ok(existsSync(join(DIR, 'favicon.ico')), 'missing public/brand/newmark/favicon.ico')
})

test('icon-512: rounded tile (corner transparent, centre-edge #0A0A0A)', () => {
  const p = readPng(join(DIR, 'icon-512.png'))
  assert.equal(p.px(0, 0)[3], 0, 'top-left corner transparent')
  assert.equal(p.px(511, 511)[3], 0, 'bottom-right corner transparent')
  // Middle of each edge: on the tile, outside the 78% mark box.
  for (const [x, y] of [[256, 1], [1, 256], [510, 256], [256, 510]]) {
    assert.deepEqual(p.px(x, y), TILE, `edge (${x},${y}) is the tile colour`)
  }
})

test('icon-192: rounded tile too', () => {
  const p = readPng(join(DIR, 'icon-192.png'))
  assert.equal(p.px(0, 0)[3], 0)
  assert.deepEqual(p.px(96, 1), TILE)
})

test('maskable + apple-touch: full-bleed square tile, opaque #0A0A0A corners', () => {
  for (const name of ['icon-maskable-192.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) {
    const p = readPng(join(DIR, name))
    const m = p.width - 1
    for (const [x, y] of [[0, 0], [m, 0], [0, m], [m, m]]) {
      assert.deepEqual(p.px(x, y), TILE, `${name} corner (${x},${y})`)
    }
  }
})

test('maskable: the mark stays inside the 80% safe zone', () => {
  const p = readPng(join(DIR, 'icon-maskable-512.png'))
  // Everything outside the central 80% circle-bounding box must be bare tile.
  const lo = Math.floor(512 * 0.1)
  const hi = Math.ceil(512 * 0.9)
  for (let y = 0; y < 512; y += 4) {
    for (let x = 0; x < 512; x += 4) {
      if (x >= lo && x < hi && y >= lo && y < hi) continue
      assert.deepEqual(p.px(x, y), TILE, `(${x},${y}) outside the safe zone`)
    }
  }
})

test('icons show the mark (not a bare tile): centre-column pixels differ from the tile', () => {
  for (const name of ['icon-512.png', 'icon-maskable-512.png', 'favicon-32.png']) {
    const p = readPng(join(DIR, name))
    let marked = 0
    for (let y = 0; y < p.height; y++) {
      const [r, g, b] = p.px(Math.floor(p.width / 2), y)
      if (r > 0x40 || g > 0x40 || b > 0x40) marked++
    }
    assert.ok(marked > p.height * 0.2, `${name}: mark visible (${marked} lit px in the centre column)`)
  }
})

test('splash-mark-512: mark only, transparent background', () => {
  const p = readPng(join(DIR, 'splash-mark-512.png'))
  for (const [x, y] of [[0, 0], [511, 0], [0, 511], [511, 511], [256, 2]]) {
    assert.equal(p.px(x, y)[3], 0, `(${x},${y}) transparent`)
  }
  assert.equal(p.px(256, 256)[3] > 0 || p.px(256, 200)[3] > 0, true, 'mark present in the middle')
})

test('favicon.ico holds 16x16 and 32x32', () => {
  const buf = readFileSync(join(DIR, 'favicon.ico'))
  assert.equal(buf.readUInt16LE(0), 0, 'ICO reserved')
  assert.equal(buf.readUInt16LE(2), 1, 'ICO type icon')
  const n = buf.readUInt16LE(4)
  const sizes = new Set<number>()
  for (let i = 0; i < n; i++) sizes.add(buf[6 + i * 16] || 256)
  assert.ok(sizes.has(16), `ICO has 16 (has ${[...sizes]})`)
  assert.ok(sizes.has(32), `ICO has 32 (has ${[...sizes]})`)
})

// 13 Dec 2026: the new logo is the default. Each standard icon file is the
// newmark file, byte for byte, and no longer the old Spotlight & Crowd art.
const DEFAULT_ICONS: Record<string, string> = {
  'public/icon-192x192.png': 'icon-192.png',
  'public/icon-512x512.png': 'icon-512.png',
  'public/icon-maskable-192.png': 'icon-maskable-192.png',
  'public/icon-maskable-512.png': 'icon-maskable-512.png',
  'public/apple-touch-icon.png': 'apple-touch-icon.png',
  'public/favicon-16x16.png': 'favicon-16.png',
  'public/favicon-32x32.png': 'favicon-32.png',
  'src/app/favicon.ico': 'favicon.ico',
}
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex')

test('default icon files are the newmark art (byte-identical)', () => {
  for (const [file, nm] of Object.entries(DEFAULT_ICONS)) {
    assert.equal(sha(join(ROOT, file)), sha(join(DIR, nm)), `${file} != public/brand/newmark/${nm}`)
  }
})

test('default icon files are no longer the old Spotlight & Crowd art', () => {
  // sha256 of the old files on origin/qa at 97023a57 (12 Dec 2026).
  const OLD: Record<string, string> = {
    'public/icon-512x512.png': 'ff5bd709b5cebd8e52e169932ca7f9cb46a9b0cf2af1f35d7393567bb4b56ced',
    'public/favicon-32x32.png': 'fe8533cd19f00290b1f8d672234e7876a6b601eb634f8f966f5a1a9e1c293d03',
  }
  for (const [file, old] of Object.entries(OLD)) assert.notEqual(sha(join(ROOT, file)), old, `${file} is still the old art`)
})

test('src/app/icon.svg is removed (Next serves src/app/favicon.ico as the tab icon)', () => {
  assert.ok(!existsSync(join(ROOT, 'src', 'app', 'icon.svg')))
})

test('manifest keeps its icon paths (now newmark art)', () => {
  const src = readFileSync(join(ROOT, 'src', 'app', 'manifest.ts'), 'utf8')
  for (const p of ['/icon-192x192.png', '/icon-512x512.png', '/icon-maskable-192.png', '/icon-maskable-512.png']) {
    assert.ok(src.includes(`'${p}'`), `manifest lists ${p}`)
  }
})

test('every NEW_LOGO_NEWMARK_ICONS path is a generated file', () => {
  for (const url of Object.values(NEW_LOGO_NEWMARK_ICONS)) {
    assert.ok(url.startsWith('/brand/newmark/'), url)
    assert.ok(existsSync(join(ROOT, 'public', url)), `missing public${url}`)
  }
})

test('no runtime icon swap any more (layout script + NewLogoProvider)', () => {
  const src = readFileSync(join(ROOT, 'src', 'app', 'layout.tsx'), 'utf8')
  const i = src.indexOf('id="afa-logo-cover"')
  assert.ok(i > 0, 'new-logo cover script present')
  const script = src.slice(i, src.indexOf('</script>', i))
  assert.ok(!script.includes('NEW_LOGO_NEWMARK_ICONS'), 'cover script does not rewrite icon links')
  assert.ok(!script.includes('link[rel~="icon"]'), 'cover script does not touch icon links')
  const prov = readFileSync(join(ROOT, 'src', 'components', 'brand', 'NewLogoProvider.tsx'), 'utf8')
  assert.ok(!/swapIcons|rel="icon"|apple-touch-icon/.test(prov), 'provider does not swap icons')
  // The root layout must not read cookies on the server (stays static).
  assert.ok(!/from ["']next\/headers["']/.test(src), 'layout does not import next/headers')
})

console.log(`\n${passed} passed`)
