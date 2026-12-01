// The Windows library on disk, as ready-made pieces: <userData>/library/head.json + <list>.<n>.json (a JSON array of up to PART items).
// One 100-160 MB library.json had to be read, parsed and cut into pieces again at every start (~1 s before the first piece could go
// to the window, and ~400 MB of objects kept in the worker); a piece is now a file that is sent as it is.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Library } from '../shared/types'

/** Items per piece, also what the window asks for (see library:part) */
export const PART = 20_000
export const LISTS = ['channels', 'movies', 'series'] as const
type List = (typeof LISTS)[number]
export type Counts = Record<List, number>
type Meta = Omit<Library, List>

const where = (dir: string) => join(dir, 'library')
const piece = (dir: string, list: List, i: number) => join(where(dir), `${list}.${i}.json`)

/** Writes the whole library to a new folder and swaps it in; the head is written last, so a folder without one is never read. */
export async function saveLibrary(dir: string, lib: Library): Promise<void> {
  const tmp = `${where(dir)}.tmp`
  await rm(tmp, { recursive: true, force: true })
  await mkdir(tmp, { recursive: true })
  const counts = { channels: lib.channels.length, movies: lib.movies.length, series: lib.series.length }
  for (const list of LISTS)
    for (let i = 0; i * PART < lib[list].length; i++) await writeFile(join(tmp, `${list}.${i}.json`), JSON.stringify(lib[list].slice(i * PART, (i + 1) * PART)))
  const { channels: _c, movies: _m, series: _s, ...meta } = lib
  await writeFile(join(tmp, 'head.json'), JSON.stringify({ meta, counts }))
  await rm(where(dir), { recursive: true, force: true })
  await rename(tmp, where(dir))
}

/** What the library is, without its lists; null if there is none (or it was never finished) */
export async function readHead(dir: string): Promise<{ meta: Meta; counts: Counts } | null> {
  const open = () => readFile(join(where(dir), 'head.json'), 'utf8')
  let text: string | null = await open().catch(() => null)
  if (text === null) {
    // stopped between removing the old folder and renaming the new one: the new one is complete if it has its head
    const done = await readFile(join(`${where(dir)}.tmp`, 'head.json'), 'utf8').then(() => true, () => false)
    if (done) {
      await rm(where(dir), { recursive: true, force: true })
      await rename(`${where(dir)}.tmp`, where(dir)).catch(() => {})
      text = await open().catch(() => null)
    }
  }
  try {
    return text === null ? null : (JSON.parse(text) as { meta: Meta; counts: Counts })
  } catch {
    return null
  }
}

/** The text of the piece starting at item `from` (a multiple of PART) */
export const readPiece = (dir: string, list: List, from: number) => readFile(piece(dir, list, from / PART), 'utf8')

/** The whole library, parsed (only for refreshing it and for matching the guide: handing it to the window needs no parsing) */
export async function readLibrary(dir: string): Promise<Library | null> {
  const head = await readHead(dir)
  if (!head) return null
  const lib = { ...head.meta, channels: [], movies: [], series: [] } as unknown as Library
  for (const list of LISTS) {
    const all: unknown[] = []
    for (let i = 0; i * PART < head.counts[list]; i++) for (const x of JSON.parse(await readFile(piece(dir, list, i), 'utf8')) as unknown[]) all.push(x)
    ;(lib[list] as unknown[]) = all
  }
  return lib
}
