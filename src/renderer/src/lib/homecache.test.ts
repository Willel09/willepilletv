import assert from 'node:assert/strict'
import { test } from 'node:test'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v)
}
const { saveHome, loadHome, clearHome } = await import('./homecache.ts')

const t = (id: string, extra: object = {}) => ({ id, kind: 'movie', name: id, plot: 'long text', ...extra })
const rows = () => ({ featured: [t('a')], forYou: [t('b')], newMovies: [t('c')], newSeries: [], topRated: [t('d')], last: t('e'), similar: [], signals: [], fresh: [] })

test('homecache: rows come back, without the long plot text', () => {
  saveHome('p1', rows(), 1000)
  const r = loadHome('p1', 2000)!
  assert.deepEqual(r.newMovies.map((x) => x.id), ['c'])
  assert.equal(r.last?.id, 'e')
  assert.equal('plot' in r.forYou[0] && r.forYou[0].plot !== undefined, false)
})
test('homecache: one cache per profile, and a missing one is null', () => {
  saveHome('p1', rows(), 1000)
  assert.equal(loadHome('p2', 1000), null)
})
test('homecache: too old, another version or damaged data is not used', () => {
  saveHome('p3', rows(), 1000)
  assert.equal(loadHome('p3', 1000 + 15 * 86400_000), null)
  mem.set('lumen:home:p3', JSON.stringify({ v: 99, at: 1000, rows: rows() }))
  assert.equal(loadHome('p3', 2000), null)
  mem.set('lumen:home:p3', '{not json')
  assert.equal(loadHome('p3', 2000), null)
  mem.set('lumen:home:p3', JSON.stringify({ v: 1, at: 1000, rows: { featured: 3 } }))
  assert.equal(loadHome('p3', 2000), null)
  clearHome('p1')
  assert.equal(loadHome('p1', 2000), null)
})
test('homecache: a series with its episodes inline is left out, not cut in half', () => {
  saveHome('p4', { ...rows(), newSeries: [{ id: 's', kind: 'series', episodes: [{}] }, { id: 's2', kind: 'series' }] }, 1000)
  assert.deepEqual(loadHome('p4', 2000)!.newSeries.map((x) => x.id), ['s2'])
})
