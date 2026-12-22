// BUG-2612-041 - self-test for src/lib/mask-phone.ts (the masked number on
// /verify-phone when the phone is already verified). Regression shape: on
// origin/qa the module does not exist, so this fails; passes on the branch.
//
//   npx tsx scripts/mask-phone.test.ts
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

let passed = 0
let failed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    passed++
    console.log(`ok - ${name}`)
  } catch (e) {
    failed++
    console.log(`not ok - ${name}\n${(e as Error).message}`)
  }
}

async function main() {
  const file = join(process.cwd(), 'src/lib/mask-phone.ts')
  await test('module exists', () => assert.ok(existsSync(file), 'src/lib/mask-phone.ts missing'))
  if (!existsSync(file)) return
  const { maskPhone } = await import('../src/lib/mask-phone')
  await test('+91 E.164 keeps the last five', () => assert.equal(maskPhone('+919876511811'), '+91 ••••• 11811'))
  await test('bare 10 digits treated as +91', () => assert.equal(maskPhone('9876511811'), '+91 ••••• 11811'))
  await test('spaces and dashes ignored', () => assert.equal(maskPhone('+91 98765-11811'), '+91 ••••• 11811'))
  await test('other country keeps the last four', () => assert.equal(maskPhone('+14155550123'), '••••• 0123'))
  await test('never shows the full +91 number', () => assert.ok(!maskPhone('+919876511811').includes('98765')))
  await test('empty/null gives empty string', () => {
    assert.equal(maskPhone(null), '')
    assert.equal(maskPhone(undefined), '')
    assert.equal(maskPhone(''), '')
  })
}

main().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
})
