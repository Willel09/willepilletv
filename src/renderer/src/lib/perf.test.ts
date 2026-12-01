import assert from 'node:assert/strict'
import { test } from 'node:test'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
const { perfSet, perfStart, perfEnd, perfLoad, perfNow, perfReset } = await import('./perf.ts')

test('perf: last, worst and count per measurement, kept on the device', () => {
  perfSet('category', 90)
  perfSet('category', 140)
  perfSet('category', 80)
  assert.deepEqual(perfNow().category, { last: 80, worst: 140, n: 3 })
  assert.deepEqual(perfLoad().category, { last: 80, worst: 140, n: 3 })
})
test('perf: a measurement started and ended gives the time in between; ending without a start does nothing', async () => {
  perfReset()
  perfEnd('search')
  assert.equal(perfNow().search, undefined)
  perfStart('search')
  await new Promise((r) => setTimeout(r, 20))
  perfEnd('search')
  assert.ok(perfNow().search!.last >= 15 && perfNow().search!.n === 1)
  perfEnd('search')
  assert.equal(perfNow().search!.n, 1)
})
test('perf: a new launch starts empty but the last one stays readable until it has numbers', () => {
  perfSet('home', 300, { titles: 500000 })
  perfReset()
  assert.deepEqual(perfNow(), {})
  assert.equal(perfLoad().home!.last, 300)
  assert.equal(perfLoad().titles, 500000)
})
