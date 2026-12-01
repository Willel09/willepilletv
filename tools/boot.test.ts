import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const LOCAL = { version: '1.0.0', js: 'assets/a.js', css: 'assets/a.css' }
const REMOTE = 'https://example.test/lumen/'
const src = readFileSync('tools/boot.js', 'utf8').replace('__LOCAL__', JSON.stringify(LOCAL)).replace('__REMOTE__', JSON.stringify(REMOTE))

/** Runs the boot loader in a fake page. `manifest`: what the server answers (null = offline, 'slow' = after the 4 s wait). */
function boot(opts: { manifest: object | null | 'slow'; cached?: object; href?: string }) {
  const store = new Map<string, string>(opts.cached ? [['lumen:boot', JSON.stringify(opts.cached)]] : [])
  const timers: (() => void)[] = []
  const scripts: { src: string; onerror?: () => void }[] = []
  let answer: (m: unknown) => void = () => {}
  const win: Record<string, unknown> = {
    fetch: () => new Promise((res, rej) => (opts.manifest === null ? rej(new Error('offline')) : (answer = (m) => res({ json: async () => m })), opts.manifest !== 'slow' && opts.manifest !== null && answer(opts.manifest))),
    __LUMEN_BOOT__: undefined
  }
  const ctx = vm.createContext({
    window: win,
    location: { href: opts.href ?? 'file:///index.html' },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    document: {
      createElement: () => ({}),
      head: { appendChild: () => {} },
      body: { appendChild: (s: { src: string }) => void scripts.push(s) }
    },
    fetch: win.fetch,
    setTimeout: (f: () => void) => void timers.push(f),
    Date,
    JSON
  })
  Object.assign(win, ctx)
  vm.runInContext(src, ctx)
  const settle = () => new Promise((r) => setImmediate(r))
  return { win, store, timers, scripts, settle, answer: (m: unknown) => answer(m) }
}

test('online with a newer build: runs the new build and remembers it', async () => {
  const m = { version: '1.1.0', js: 'assets/b.js', css: 'assets/b.css' }
  const b = boot({ manifest: m })
  await b.settle()
  assert.equal(b.scripts[0].src, './assets/a.js'.replace('./', REMOTE).replace('a.js', 'b.js'))
  assert.equal(JSON.parse(b.store.get('lumen:boot')!).version, '1.1.0')
})

test('slow network: the last newer build seen runs at once, not the old bundled one', async () => {
  const cached = { version: '1.1.0', js: 'assets/b.js', css: 'assets/b.css' }
  const b = boot({ manifest: 'slow', cached })
  assert.equal(b.scripts.length, 1)
  assert.equal(b.scripts[0].src, REMOTE + 'assets/b.js')
  b.timers.forEach((t) => t()) // the 4 s wait is not needed: nothing starts twice
  assert.equal(b.scripts.length, 1)
})

test('offline and nothing remembered: the bundled build after 4 seconds', async () => {
  const b = boot({ manifest: null })
  await b.settle()
  assert.equal(b.scripts.length, 0)
  b.timers.forEach((t) => t())
  assert.equal(b.scripts[0].src, './assets/a.js')
})

test('the remembered build is gone from the server: the freshly fetched one runs, not the old bundled one', async () => {
  const cached = { version: '1.1.0', js: 'assets/b.js', css: 'assets/b.css' }
  const b = boot({ manifest: 'slow', cached })
  assert.equal(b.scripts[0].src, REMOTE + 'assets/b.js')
  b.answer({ version: '1.2.0', js: 'assets/c.js', css: 'assets/c.css' }) // the server's answer arrives
  await b.settle()
  b.scripts[0].onerror!() // the remembered build 404s
  assert.equal(b.scripts[1].src, REMOTE + 'assets/c.js')
})

test('the remembered build is gone and the server does not answer: the bundled build, after the wait', async () => {
  const cached = { version: '1.1.0', js: 'assets/b.js', css: 'assets/b.css' }
  const b = boot({ manifest: 'slow', cached })
  b.scripts[0].onerror!()
  assert.equal(b.scripts.length, 1)
  b.timers.forEach((t) => t())
  assert.equal(b.scripts[1].src, './assets/a.js')
})

test('an older or equal remembered build is ignored', async () => {
  const b = boot({ manifest: 'slow', cached: { version: '0.9.0', js: 'assets/z.js', css: 'assets/z.css' } })
  assert.equal(b.scripts.length, 0)
})

test('the web app itself (served from the update address) just starts', () => {
  const b = boot({ manifest: null, href: REMOTE + 'index.html' })
  assert.equal(b.scripts[0].src, './assets/a.js')
})
