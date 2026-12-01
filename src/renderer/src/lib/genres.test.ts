import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildGenres, cleanGenres, genresIn } from './genres.ts'

test('genres: read out of a category name, whatever tags and language surround it', () => {
  assert.deepEqual(genresIn('SE | ACTION 4K'), ['Action'])
  assert.deepEqual(genresIn('EN - Action & Adventure HD'), ['Action', 'Adventure'])
  assert.deepEqual(genresIn('Komedi'), ['Comedy'])
  assert.deepEqual(genresIn('Skräck'), ['Horror'])
  assert.deepEqual(genresIn('Dokumentär'), ['Documentary'])
  assert.deepEqual(genresIn('Sci-Fi & Fantasy'), ['Fantasy', 'Sci-Fi'])
  assert.deepEqual(genresIn('Category 7'), [])
  assert.deepEqual(genresIn('NETFLIX 2024'), [])
})
test('genres: a title\'s own genre text is cleaned and deduplicated', () => {
  assert.deepEqual(cleanGenres('Action, Sci-Fi / Aventura'), ['Action', 'Sci-Fi', 'Adventure'])
  assert.deepEqual(cleanGenres('Drama|Drama; Thriller'), ['Drama', 'Thriller'])
  assert.deepEqual(cleanGenres('Made in 2020'), [])
  assert.deepEqual(cleanGenres(undefined), [])
})
test('genres: categories of one genre are merged, a merged title is counted once', () => {
  const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' }, both = { id: 'x', groups: ['SE Action', 'EN Action'] }
  const g = buildGenres([
    { name: 'SE Action', items: [a, both] },
    { name: 'EN Action', items: [b, both] },
    { name: 'Comedy', items: [c] },
    { name: 'Category 3', items: [{ id: 'z' }] }
  ])
  assert.deepEqual(g.map((x) => [x.genre, x.items.length]), [['Action', 3], ['Comedy', 1]])
})
