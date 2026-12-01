import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createIndexBuilder, lookup, lookupBy } from './searchindex.ts'

const build = (keys: string[]) => {
  const b = createIndexBuilder(keys.length)
  keys.forEach((k, i) => b.add(i, k))
  return b.finish()
}

const keys = ['the matrix', 'matrix reloaded', 'spider man', 'spider man far from home', 'midnight run', 'matrix revolutions', 'heat', 'man of steel', 'the man from uncle']

test('words are found by their start, every query word must match, order of words does not matter', () => {
  const ix = build(keys)
  assert.deepEqual(lookup(ix, ['matrix']).sort(), [0, 1, 5])
  assert.deepEqual(lookup(ix, ['matr']).sort(), [0, 1, 5]) // a prefix
  assert.deepEqual(lookup(ix, ['spid', 'man']).sort(), [2, 3])
  assert.deepEqual(lookup(ix, ['man', 'spider']).sort(), [2, 3])
  assert.deepEqual(lookup(ix, ['man']).sort(), [2, 3, 7, 8]) // "man" starts "man" in four titles
  assert.deepEqual(lookup(ix, ['matrix', 'spider']), [])
  assert.deepEqual(lookup(ix, ['zzz']), [])
  assert.deepEqual(lookup(ix, []), [])
})

test('a repeated word in a title counts the title once, and the result has no duplicates', () => {
  const ix = build(['go go go', 'goal', 'gone with the wind'])
  assert.deepEqual(lookup(ix, ['go']).sort(), [0, 1, 2])
})

test('with a cap, whole-word hits are kept before longer words', () => {
  const ix = build(['man a', 'manual b', 'manic c', 'manor d', 'man e'])
  const got = lookup(ix, ['man'], 2).sort()
  assert.deepEqual(got, [0, 4]) // the two titles that have the word "man" itself
})

test('it agrees with scanning, on a larger generated library', () => {
  const w = ['alpha', 'beta', 'gamma', 'delta', 'omega', 'matrix', 'hunter', 'night', 'dark', 'light', 'star', 'wars']
  const lib = Array.from({ length: 20_000 }, (_, i) => [w[i % 12], w[(i * 7 + 3) % 12], i % 5 ? w[(i * 11) % 12] : ''].filter(Boolean).join(' '))
  const ix = build(lib)
  for (const q of [['star', 'wars'], ['mat'], ['night', 'dar'], ['omega'], ['zz']]) {
    const want = lib.map((k, i) => ({ k, i })).filter(({ k }) => q.every((t) => k.split(' ').some((x) => x.startsWith(t)))).map((x) => x.i)
    assert.deepEqual(lookup(ix, q, 1e9).sort((a, b) => a - b), want, q.join(' '))
  }
})

test('finishAsync builds the same index as finish, giving the screen turns in between', async () => {
  const names = Array.from({ length: 5000 }, (_, i) => `alpha${i % 37} beta${i % 11} film ${i}`)
  const make = () => {
    const b = createIndexBuilder(names.length)
    names.forEach((n, i) => b.add(i, n))
    return b
  }
  const a = make().finish()
  let turns = 0
  const b = await make().finishAsync(() => (turns++, Promise.resolve()), -1) // budget -1: a turn at every step
  assert.deepEqual(b.tokens, a.tokens)
  assert.deepEqual([...b.start], [...a.start])
  assert.deepEqual([...b.items], [...a.items])
  assert.ok(turns > 0)
})

test('lookupBy: parts of words and typos come from the vocabulary, a query that matches nothing finds nothing at once', () => {
  const ix = build(keys)
  const part = (t: string) => (w: string) => w.includes(t)
  // "atrix" is in the middle of "matrix": three titles
  assert.deepEqual(lookupBy(ix, ['atrix'], part).sort(), [0, 1, 5])
  // every word has to match, in any word of the title
  assert.deepEqual(lookupBy(ix, ['atrix', 'rel'], part), [1])
  assert.deepEqual(lookupBy(ix, ['zzzz', 'qqqq'], part), [])
  // a matcher that allows one typo in "matrix"
  const typo = (t: string) => (w: string) => w === t || (t.length === 6 && w.length === 6 && [...w].filter((c, i) => c === t[i]).length >= 5)
  assert.deepEqual(lookupBy(ix, ['matrax'], typo).sort(), [0, 1, 5])
  // the exact word's titles survive a cap
  assert.equal(lookupBy(ix, ['man'], part, 1).length, 1)
})
