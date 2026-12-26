// Batch 4 A1 item 2 (25 Dec) - the note notification links to
// /dashboard/admin/feedback#event-notes. The service worker's
// notificationclick must keep the hash when it navigates an open app, and
// an app already on that page must still be told to scroll (a same-hash
// fragment navigation does nothing). Runs public/sw.js in a vm with fake
// clients. Regression shape: on origin/qa no AFA_SCROLL_TO_HASH message is
// posted, so this fails; on the branch it passes.
//
//   npx tsx scripts/sw-notification-click.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const ORIGIN = 'https://qa.example.test'
type Handler = (event: unknown) => void

function loadSw() {
  const handlers: Record<string, Handler> = {}
  const self: Record<string, unknown> = {
    location: new URL(ORIGIN + '/sw.js'),
    addEventListener: (type: string, fn: Handler) => {
      handlers[type] = fn
    },
    skipWaiting: () => Promise.resolve(),
    clients: {},
    registration: { showNotification: () => Promise.resolve() },
  }
  const ctx = vm.createContext({ self, URL, console, caches: {}, fetch: () => Promise.reject(new Error('no fetch')), setTimeout, Response, Request, Headers })
  vm.runInContext(readFileSync('public/sw.js', 'utf8'), ctx)
  return { handlers, self }
}

function fakeClient(url: string) {
  const log: { navigated: string[]; messages: string[]; focused: number } = { navigated: [], messages: [], focused: 0 }
  return {
    log,
    client: {
      url,
      focus: async () => void log.focused++,
      navigate: async (u: string) => void log.navigated.push(u),
      postMessage: (m: unknown) => void log.messages.push(JSON.stringify(m)),
    },
  }
}

async function click(url: string, clients: ReturnType<typeof fakeClient>[]) {
  const { handlers, self } = loadSw()
  const opened: string[] = []
  self.clients = {
    matchAll: async () => clients.map((c) => c.client),
    openWindow: async (u: string) => void opened.push(u),
  }
  let wait: Promise<unknown> = Promise.resolve()
  handlers.notificationclick({ notification: { close() {}, data: { url } }, waitUntil: (p: Promise<unknown>) => (wait = p) })
  await wait
  return opened
}

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

async function main() {
  const NOTE = '/dashboard/admin/feedback#event-notes'

  await test('app open on another page: navigates with the hash kept, no scroll message', async () => {
    const c = fakeClient(ORIGIN + '/profile')
    await click(NOTE, [c])
    assert.deepEqual(c.log.navigated, [ORIGIN + NOTE])
    assert.equal(c.log.focused, 1)
    assert.deepEqual(c.log.messages, [])
  })

  await test('app already on that page (same hash): still told to scroll', async () => {
    const c = fakeClient(ORIGIN + NOTE)
    await click(NOTE, [c])
    assert.deepEqual(c.log.navigated, [ORIGIN + NOTE])
    assert.deepEqual(c.log.messages, [JSON.stringify({ type: "AFA_SCROLL_TO_HASH", hash: "#event-notes" })])
  })

  await test('app on that page without a hash: navigates and is told to scroll', async () => {
    const c = fakeClient(ORIGIN + '/dashboard/admin/feedback')
    await click(NOTE, [c])
    assert.deepEqual(c.log.messages, [JSON.stringify({ type: "AFA_SCROLL_TO_HASH", hash: "#event-notes" })])
  })

  await test('no app open: opens a window on the full URL with the hash', async () => {
    const opened = await click(NOTE, [])
    assert.deepEqual(opened, [ORIGIN + NOTE])
  })

  await test('a URL without a hash: no scroll message', async () => {
    const c = fakeClient(ORIGIN + '/tickets')
    await click('/tickets', [c])
    assert.deepEqual(c.log.messages, [])
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
