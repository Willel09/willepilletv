// Library and TV guide work for the Windows app, off the main process. Parsing a 160 MB library, building
// it from a provider's lists or a guide blocks for seconds; on the main thread Windows then shows
// "Lumen is not responding". The library stays here; the main process only passes messages through.
import { parentPort, workerData } from 'node:worker_threads'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Epg, Library, Settings, Source } from '../shared/types'
import { buildEpg, buildLibrary, emptyLibrary, isMerged, mergeLibrary } from '../shared/core/library'
import { EPG_PIECE, groupEpg, groupsOfStored, splitGroups, type EpgGroup, type StoredEpg } from '../shared/core/epgpieces'
import { gunzipSync } from 'node:zlib'
import { readHead, readLibrary, readPiece, saveLibrary } from './libstore'

const dir: string = workerData.dir
const file = (name: string) => join(dir, `${name}.json`)
const read = (name: string) => readFile(file(name), 'utf8').catch(() => null)
// via a temporary file: a crash halfway through a 150 MB write must not leave a corrupt cache behind
const write = (name: string, text: string) =>
  writeFile(`${file(name)}.tmp`, text)
    .then(() => rename(`${file(name)}.tmp`, file(name)))
    .catch(() => {})

/** The library lives on disk as pieces (see libstore.ts) and goes to the window as they are; it is parsed here only to refresh it or to match the guide */
let library: Library | null = null
/** the library being handed to the window: which version of the files it is, and which hand-over it is (pieces of an older one are refused) */
let outgoing: { version: number; gen: number } | null = null
let version = 0
let gens = 0
let loading: Promise<Library | null> | null = null
// one read at a time: boot asks for the library and the guide refresh needs it too
const loaded = () => (library ? Promise.resolve(library) : (loading ??= load().finally(() => (loading = null))))
const load = async () => {
  library = (await readLibrary(dir).catch(() => null)) ?? (await legacy())
  return library
}
/** library.json of versions before the pieces: read once, merged if it never was (before 1.3.9), saved as pieces, then removed */
let migrating: Promise<Library | null> | null = null
const legacy = () => (migrating ??= migrate().finally(() => (migrating = null)))
const migrate = async () => {
  const text = await read('library')
  let lib: Library | null = null
  try {
    lib = text ? (JSON.parse(text) as Library) : null
  } catch {
    lib = null
  }
  if (!lib) return null
  if (!isMerged(lib)) await mergeLibrary(lib, progress)
  await saveLibrary(dir, lib)
  version++
  await rm(file('library'), { force: true })
  return lib
}
const handOver = async (): Promise<Library | null> => {
  let head = await readHead(dir).catch(() => null)
  if (!head) {
    // nothing as pieces yet: an older version's file becomes pieces now
    if (await legacy().catch(() => null)) head = await readHead(dir).catch(() => null)
    if (!head) return null
  }
  // the same library asked for again keeps its number, so two transfers of it don't invalidate each other
  if (outgoing?.version !== version) outgoing = { version, gen: ++gens }
  return { ...head.meta, channels: [], movies: [], series: [], parts: { ...head.counts, gen: outgoing.gen } } as Library
}
/** The guide, handed to the window in pieces of at most EPG_PIECE programmes (1M programmes as one message was a 110 MB JSON.parse in the window) */
let epgOut: { pieces: string[]; gen: number; served: number } | null = null
const handOverEpg = (epg: Epg) => {
  const pieces = splitGroups(groupEpg(epg.programmes), EPG_PIECE).map((p) => JSON.stringify(p))
  epgOut = { pieces, gen: ++gens, served: 0 }
  return JSON.stringify({ updatedAt: epg.updatedAt, errors: epg.errors, parts: { groups: pieces.length, gen: epgOut.gen } })
}
/** The file keeps channels that share a guide once (see shared/core/epgpieces.ts); files of older versions have one list per channel */
const epgFileText = (epg: Epg) => JSON.stringify({ updatedAt: epg.updatedAt, errors: epg.errors, groups: groupEpg(epg.programmes) })
const epgFromFile = (text: string): Epg => {
  const e = JSON.parse(text) as StoredEpg & { groups?: EpgGroup[] }
  const programmes: Epg['programmes'] = {}
  if (e.groups) for (const [ids, list] of groupsOfStored(e.groups)) for (const id of ids) programmes[id] = list
  else Object.assign(programmes, e.programmes)
  return { programmes, updatedAt: e.updatedAt, errors: e.errors }
}
const progress = (m: string) => parentPort!.postMessage({ progress: m })
// downloads are done by the main process (Chromium's network stack); text is decoded here
let rseq = 0
const fetches = new Map<number, { resolve: (b: Uint8Array) => void; reject: (e: Error) => void }>()
const get = (url: string, timeoutMs?: number) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const rid = ++rseq
    fetches.set(rid, { resolve, reject })
    parentPort!.postMessage({ fetch: { rid, url, timeoutMs } })
  }).then((b) => Buffer.from(b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b).toString('utf8'))

const ops: Record<string, (...args: never[]) => Promise<unknown>> = {
  get: () => handOver(),
  refresh: async (sources: Source[], s: Settings) => {
    library = await buildLibrary(sources, s, get, progress, { previous: await loaded() })
    await saveLibrary(dir, library)
    version++
    return handOver()
  },
  // JSON text, as it is on disk
  part: async (list: 'channels' | 'movies' | 'series', from: number, want: number) => {
    // a refresh finished while the window was still fetching the previous library: start over, don't mix them
    if (outgoing?.gen !== want) throw new Error('STALE')
    try {
      return await readPiece(dir, list, from)
    } catch {
      throw new Error('STALE') // the files were replaced by a refresh just now
    }
  },
  epgGet: async () => {
    const text = await read('epg')
    try {
      return text ? handOverEpg(epgFromFile(text)) : null
    } catch {
      return null
    }
  },
  epgRefresh: async (s: Settings) => {
    const epg = await buildEpg((await loaded()) ?? emptyLibrary(), s, get, progress)
    library = null // not kept in memory between uses (~400 MB for 500k titles): the next one reads it from its pieces again
    await write('epg', epgFileText(epg))
    return handOverEpg(epg)
  },
  epgPart: async (i: number, want: number) => {
    // a refresh finished while the window was still fetching the previous guide: start over, don't mix them
    if (epgOut?.gen !== want || !epgOut.pieces[i]) throw new Error('STALE')
    const text = epgOut.pieces[i]
    // (pieces are asked for a few at a time, not necessarily in order)
    if (++epgOut.served === epgOut.pieces.length) epgOut = null // the window has them all: no need to keep 100 MB of text here
    return text
  }
}

parentPort!.on('message', async ({ id, op, args, rid, bytes, error }: { id: number; op: string; args: never[]; rid?: number; bytes?: Uint8Array; error?: string }) => {
  if (rid) {
    const f = fetches.get(rid)
    fetches.delete(rid)
    return error ? f?.reject(new Error(error)) : f?.resolve(bytes!)
  }
  try {
    parentPort!.postMessage({ id, result: await ops[op](...args) })
  } catch (e) {
    parentPort!.postMessage({ id, error: (e as Error).message })
  }
})
