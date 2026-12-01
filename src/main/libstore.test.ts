import assert from 'node:assert/strict'
import { mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PART, readHead, readLibrary, readPiece, saveLibrary } from './libstore.ts'

const lib = (n: number, tag = 'a') =>
  ({
    channels: Array.from({ length: 3 }, (_, i) => ({ kind: 'live', id: `c${i}`, name: 'C' + i })),
    movies: Array.from({ length: n }, (_, i) => ({ kind: 'movie', id: `${tag}${i}`, name: 'M' + i })),
    series: [],
    epgUrls: [], providerEpgUrls: [], accounts: {}, errors: ['e'], updatedAt: 42, merged: 'v2|'
  }) as never

test('the library comes back from its pieces, and a piece is the text of its slice', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-lib-'))
  await saveLibrary(dir, lib(PART * 2 + 5))
  const head = await readHead(dir)
  assert.deepEqual(head!.counts, { channels: 3, movies: PART * 2 + 5, series: 0 })
  assert.equal((head!.meta as { updatedAt: number }).updatedAt, 42)
  const second = JSON.parse(await readPiece(dir, 'movies', PART)) as { id: string }[]
  assert.equal(second.length, PART)
  assert.equal(second[0].id, `a${PART}`)
  assert.equal(JSON.parse(await readPiece(dir, 'movies', PART * 2)).length, 5)
  const all = (await readLibrary(dir))!
  assert.equal(all.movies.length, PART * 2 + 5)
  assert.equal(all.series.length, 0)
  assert.equal(all.errors[0], 'e')
  await rm(dir, { recursive: true })
})

test('saving again replaces the library; nothing saved reads as null', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-lib-'))
  assert.equal(await readHead(dir), null)
  assert.equal(await readLibrary(dir), null)
  await saveLibrary(dir, lib(30000, 'x'))
  await saveLibrary(dir, lib(10, 'y'))
  assert.equal((await readLibrary(dir))!.movies[0].id, 'y0')
  assert.deepEqual((await readdir(join(dir, 'library'))).sort(), ['channels.0.json', 'head.json', 'movies.0.json'])
  await rm(dir, { recursive: true })
})

test('a save that stopped after finishing its folder but before swapping it in is picked up', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-lib-'))
  await saveLibrary(dir, lib(5, 'old'))
  await saveLibrary(dir, lib(7, 'new'))
  // as if the process died between removing the old folder and renaming the new one
  await rename(join(dir, 'library'), join(dir, 'library.tmp'))
  assert.equal((await readLibrary(dir))!.movies.length, 7)
  assert.equal((await readdir(dir)).includes('library'), true)
  await rm(dir, { recursive: true })
})

test('a folder without a head (a save that never finished) is not a library', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-lib-'))
  await saveLibrary(dir, lib(5))
  await rm(join(dir, 'library', 'head.json'))
  assert.equal(await readHead(dir), null)
  await rm(dir, { recursive: true })
})
