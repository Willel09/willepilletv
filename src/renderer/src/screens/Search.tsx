import { perfEnd, perfStart } from '../lib/perf'
import { Search as SearchIcon, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ChannelTile, PosterCard } from '../components/Cards'
import { Row } from '../components/Row'
import { nowNext } from '../lib/epg'
import { rankAsync, words, type Ranked } from '../lib/search'
import { searchFast, searchLoose } from '../lib/searchRuntime'
import type { Channel, Movie, Show } from '../../../shared/types'
import { api, openDetail, playChannel, useApp, useIndex } from '../store'

const LIMIT = 60
const RECENT_KEY = 'lumen:recent-searches'
const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
  } catch {
    return []
  }
}
const keep = (list: string[]) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {
    /* private mode or full: they're just not remembered */
  }
}

export default function Search() {
  const idx = useIndex()
  const epg = useApp((s) => s.epg)
  const [q, setQ] = useState('')
  const [past, setPast] = useState(recent)
  // what you opened a result for is worth remembering; typing alone isn't
  const remember = () => {
    const t = q.trim()
    if (t.length < 2) return
    const list = [t, ...past.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8)
    setPast(list)
    keep(list)
  }

  // Debounced 200 ms, and searched in slices (see rankAsync): typing never waits for a scan of the library, and a
  // newer query drops the older one's work at once.
  type Results = { channels: Ranked<Channel>; movies: Ranked<Movie>; series: Ranked<Show>; fuzzy: boolean }
  const [results, setResults] = useState<Results | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const terms = words(q).split(' ').filter(Boolean)
    if (!terms.length) return setResults(null), setBusy(false)
    perfStart('search')
    let stale = false
    // with the index ready, the answer is there in milliseconds: no slices, no wait
    const fast = searchFast(idx, terms, LIMIT)
    if (fast) return setResults({ ...fast, fuzzy: false }), setBusy(false)
    // too little for whole words and word starts: parts of words and typos, also from the index (the vocabulary, not the titles)
    const loose = searchLoose(idx, terms, LIMIT)
    if (loose) return setResults(loose), setBusy(false)
    setBusy(true)
    const timer = setTimeout(async () => {
      const cancelled = () => stale
      const run = async (fuzzy: boolean): Promise<Results | null> => {
        const channels = await rankAsync(idx.channels, LIMIT, terms, idx.key, fuzzy, cancelled)
        const movies = channels && (await rankAsync(idx.movies, LIMIT, terms, idx.key, fuzzy, cancelled))
        const series = movies && (await rankAsync(idx.series, LIMIT, terms, idx.key, fuzzy, cancelled))
        return series && { channels: channels!, movies: movies!, series, fuzzy }
      }
      // typos are only guessed at when little was found: guessing on 500k titles is slow, and exact hits are what's wanted
      let r = await run(false)
      const slow = api.device === 'tv' && idx.channels.length + idx.movies.length + idx.series.length > 200_000
      if (r && !slow && r.channels.total + r.movies.total + r.series.total < 6) r = await run(true)
      if (r && !stale) (setResults(r), setBusy(false))
    }, 200)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [q, idx])

  // a search is over when its results have been drawn (Settings → Performance)
  useEffect(() => {
    if (results) requestAnimationFrame(() => requestAnimationFrame(() => perfEnd('search')))
  }, [results])

  const none = results && !busy && !results.channels.total && !results.movies.total && !results.series.total

  return (
    <div className="h-full overflow-y-auto pt-[100px]">
      <div className="mx-auto mb-6 max-w-2xl px-8">
        <label className="glass flex h-16 items-center gap-4 rounded-full px-6 focus-within:shadow-[inset_0_0_0_2px_var(--accent),var(--glass-shadow)]">
          <SearchIcon className="size-5.5 shrink-0 text-fg/50" />
          <input
            autoFocus={api.device !== 'tv'}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Channels, movies and series"
            className="h-full flex-1 bg-transparent text-[19px] font-medium tracking-[-0.01em] outline-none placeholder:text-fg/35"
          />
          {q && (
            <button aria-label="Clear" onClick={() => setQ('')} className="grid size-7 place-items-center rounded-full bg-fg/15 text-fg/70 hover:bg-fg/25">
              <X className="size-4" />
            </button>
          )}
        </label>
        {!results && past.length > 0 && (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {past.map((t) => (
              <button key={t} onClick={() => setQ(t)} className="glass-thin rounded-full px-4 py-1.5 text-[13px] font-medium text-fg/75 hover:text-fg">
                {t}
              </button>
            ))}
            <button onClick={() => (setPast([]), keep([]))} className="px-2 text-[12px] font-semibold text-fg/40 hover:text-fg">
              Clear
            </button>
          </div>
        )}
        {!results && (
          <p className="mt-5 text-center text-[13.5px] text-fg/40">
            Search across {idx.channels.length.toLocaleString()} channels, {idx.movies.length.toLocaleString()} movies and {idx.series.length.toLocaleString()} series
          </p>
        )}
        {busy && <p className="mt-4 text-center text-[13px] text-fg/45">Searching…</p>}
        {none && <p className="mt-10 text-center text-[15px] text-fg/50">No results for “{q}”</p>}
        {results?.fuzzy && !none && <p className="mt-4 text-center text-[13px] text-fg/45">Close matches for “{q}”</p>}
      </div>
      {results && (
        <div className="pb-16">
          {results.channels.total > 0 && (
            <Row title="Channels" count={results.channels.total}>
              {results.channels.items.map((c) => (
                <ChannelTile key={c.id} name={c.name} logo={c.logo} subtitle={nowNext(epg?.programmes[c.id]).now?.title ?? c.group} onClick={() => (remember(), playChannel(c, results.channels.items))} />
              ))}
            </Row>
          )}
          {results.movies.total > 0 && (
            <Row title="Movies" count={results.movies.total}>
              {results.movies.items.map((m) => <PosterCard key={m.id} name={m.name} poster={m.poster} rating={m.rating} onClick={() => (remember(), openDetail(m))} />)}
            </Row>
          )}
          {results.series.total > 0 && (
            <Row title="Series" count={results.series.total}>
              {results.series.items.map((s) => <PosterCard key={s.id} name={s.name} poster={s.poster} rating={s.rating} onClick={() => (remember(), openDetail(s))} />)}
            </Row>
          )}
        </div>
      )}
    </div>
  )
}
