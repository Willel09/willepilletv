// Search on the live library: the inverted index (lib/searchindex.ts) is built in the background, a little at a time, after
// the app has started and while nothing plays; until it is ready, search scans (lib/search.ts, in slices). When it is ready,
// a query costs milliseconds whatever the size of the library.
import type { Channel, Movie, Show } from '../../../shared/types'
import { cleanName } from './format'
import { matchScore, words, yieldToUi, type Ranked } from './search'
import { createIndexBuilder, lookup, type SearchIndex } from './searchindex'
import { useApp, type LibraryIndex } from '../store'

interface State {
  ix: SearchIndex | null
  building: boolean
}
const states = new WeakMap<LibraryIndex, State>()
const stateOf = (idx: LibraryIndex) => {
  let s = states.get(idx)
  if (!s) states.set(idx, (s = { ix: null, building: false }))
  return s
}

/** The index of this library if it is built */
export const searchIndexOf = (idx: LibraryIndex): SearchIndex | null => states.get(idx)?.ix ?? null

/** Starts building the index (once per library), in slices of about 10 ms; it waits while a film is playing */
export function prepareSearch(idx: LibraryIndex, budgetMs = 10, turn: () => Promise<void> = yieldToUi) {
  const s = stateOf(idx)
  if (s.ix || s.building) return
  s.building = true
  const lists: { name: string }[][] = [idx.channels, idx.movies, idx.series]
  const total = lists.reduce((n, l) => n + l.length, 0)
  const b = createIndexBuilder(total)
  void (async () => {
    let g = 0
    let until = performance.now() + budgetMs
    for (const list of lists) {
      for (let i = 0; i < list.length; ) {
        for (const stop = Math.min(list.length, i + 64); i < stop; i++) b.add(g++, words(cleanName(list[i].name)))
        if (performance.now() >= until) {
          // a film that plays gets the processor to itself
          while (useApp.getState().player && !useApp.getState().playerMini) await new Promise((r) => setTimeout(r, 2000))
          await turn()
          until = performance.now() + budgetMs
        }
      }
    }
    s.ix = await b.finishAsync(turn)
    s.building = false
  })()
}

export interface Hits {
  channels: Ranked<Channel>
  movies: Ranked<Movie>
  series: Ranked<Show>
}

/**
 * The best matches per kind, from the index: whole words and word starts, ranked as the scan ranks them. null when the index
 * isn't ready or found fewer than `enough` titles (then the scan, which also finds parts of words and typos, takes over).
 */
export function searchFast(idx: LibraryIndex, terms: string[], limit: number, enough = 6, cap = 8000): Hits | null {
  const ix = searchIndexOf(idx)
  if (!ix) return null
  const found = lookup(ix, terms, cap)
  if (found.length < enough) return null
  const nc = idx.channels.length
  const nm = idx.movies.length
  const kinds = [
    { list: idx.channels as { id: string; name: string; poster?: string; rating?: number }[], base: 0, best: [] as { x: unknown; s: number }[], total: 0 },
    { list: idx.movies as { id: string; name: string; poster?: string; rating?: number }[], base: nc, best: [] as { x: unknown; s: number }[], total: 0 },
    { list: idx.series as { id: string; name: string; poster?: string; rating?: number }[], base: nc + nm, best: [] as { x: unknown; s: number }[], total: 0 }
  ]
  for (const g of found) {
    const k = g < nc ? kinds[0] : g < nc + nm ? kinds[1] : kinds[2]
    const x = k.list[g - k.base]
    let s = matchScore(idx.key(x), terms, false)
    if (s === null) continue
    k.total++
    s += (x.poster ? 0.4 : 0) + (x.rating ?? 0) * 0.03
    if (k.best.length === limit && s <= k.best[limit - 1].s) continue
    let j = k.best.length
    while (j > 0 && k.best[j - 1].s < s) j--
    k.best.splice(j, 0, { x, s })
    if (k.best.length > limit) k.best.pop()
  }
  const out = (k: (typeof kinds)[number]) => ({ items: k.best.map((b) => b.x), total: k.total })
  return { channels: out(kinds[0]) as Ranked<Channel>, movies: out(kinds[1]) as Ranked<Movie>, series: out(kinds[2]) as Ranked<Show> }
}

/**
 * The titles of `kind` matching the typed words, for filtering a category: the set of matching titles from the index, or null
 * when the index isn't ready (the caller scans then).
 */
export function matchingTitles(idx: LibraryIndex, kind: 'movies' | 'series', terms: string[], cap = 30_000): (Movie | Show)[] | null {
  const ix = searchIndexOf(idx)
  if (!ix) return null
  const base = kind === 'movies' ? idx.channels.length : idx.channels.length + idx.movies.length
  const list = kind === 'movies' ? idx.movies : idx.series
  return lookup(ix, terms, cap).filter((g) => g >= base && g < base + list.length).map((g) => list[g - base])
}
