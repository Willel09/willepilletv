import { buildGenres } from '../lib/genres'
import { BookmarkCheck, Clapperboard, Heart, History, Library, List, Search, Tag, X } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { perfEnd } from '../lib/perf'
import type { Movie, Show } from '../../../shared/types'
import { PosterCard } from '../components/Cards'
import { CategorySidebar } from '../components/CategorySidebar'
import { PosterGrid } from '../components/PosterGrid'
import { Empty, Loading, Segmented } from '../components/ui'
import { matchScore, words } from '../lib/search'
import { matchingTitles } from '../lib/searchRuntime'
import { listsOf, openDetail, setGroup, toggleWatchlist, useApp, useIndex } from '../store'
import { ALL, FAV } from './Live'

export const RECENT = '__recent'
const WATCH = '__watch'
const LIST = '__list:'
const GENRE = '__genre:'
type Sort = 'added' | 'az' | 'rating'
const collator = new Intl.Collator()
/** Sorts a copy, unless the list already is in that order (the library usually is: most of the time costs nothing) */
function sorted<T>(list: T[], cmp: (a: T, b: T) => number): T[] {
  for (let i = 1; i < list.length; i++) if (cmp(list[i - 1], list[i]) > 0) return [...list].sort(cmp)
  return list
}

/** Movies and Series share one browse screen: category sidebar + sortable virtual poster grid */
export default function Browse({ kind }: { kind: 'movies' | 'series' }) {
  const loadingLib = useApp((s) => s.libraryLoading)
  const idx = useIndex()
  const favs = useApp((s) => s.favorites)
  const watchlist = useApp((s) => s.watchlist)
  const history = useApp((s) => s.history)
  const customLists = useApp((s) => s.customLists)
  const profile = useApp((s) => s.activeProfile)
  const [hideSeen, setHideSeen] = useState(false)
  const group = useApp((s) => s.group[kind]) ?? ALL
  // the category change is over when the new list has been drawn (Settings → Performance)
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => perfEnd('category')))
  }, [group])
  const [sort, setSort] = useState<Sort>('added')
  const [q, setQ] = useState('')
  const dq = useDeferredValue(q) // typing is shown first, the filtering of a big category follows
  const all: (Movie | Show)[] = kind === 'movies' ? idx.movies : idx.series
  const groups = kind === 'movies' ? idx.movieGroups : idx.seriesGroups
  const itemKind = kind === 'movies' ? 'movie' : 'series'

  // "Hide watched": the ids watched to the end (the history keeps the last 300). Only this needs the history; the list below
  // must not be rebuilt (and re-sorted) every time a position is saved while something plays over this screen.
  const seen = useMemo(
    () => (hideSeen && kind === 'movies' ? new Set(history.filter((h) => h.kind === 'movie' && h.duration > 0 && h.position >= h.duration * 0.95).map((h) => h.id)) : null),
    [hideSeen, kind, history]
  )
  // the provider's categories read as genres ("SE | ACTION 4K" and "EN - Action HD" are both Action)
  const genres = useMemo(() => buildGenres<Movie | Show>(groups), [groups])
  const cats = useMemo(
    () => [
      { key: ALL, label: kind === 'movies' ? 'All Movies' : 'All Series', count: all.length, icon: kind === 'movies' ? <Clapperboard className="size-4" /> : <Library className="size-4" /> },
      { key: RECENT, label: 'Recently Added', count: Math.min(200, all.length), icon: <History className="size-4" /> },
      { key: WATCH, label: 'Watchlist', count: watchlist.filter((f) => f.kind === itemKind).length, icon: <BookmarkCheck className="size-4" /> },
      { key: FAV, label: 'Favorites', count: favs.filter((f) => f.kind === itemKind).length, icon: <Heart className="size-4" /> },
      ...listsOf(customLists, profile).map((l) => ({ key: LIST + l.id, label: l.name, count: l.items.filter((f) => f.kind === itemKind).length, icon: <List className="size-4" /> })),
      ...genres.map((g) => ({ key: GENRE + g.genre, label: `Genre · ${g.genre}`, count: g.items.length, icon: <Tag className="size-4" /> })),
      ...groups.map((g) => ({ key: g.name, label: g.name, count: g.items.length }))
    ],
    [all, groups, genres, favs, watchlist, customLists, profile, kind, itemKind]
  )

  const items = useMemo(() => {
    let list: (Movie | Show)[]
    if (group === ALL) list = all
    else if (group === RECENT) list = [...all].sort((a, b) => (b.added ?? 0) - (a.added ?? 0)).slice(0, 200)
    else if (group === FAV) list = favs.filter((f): f is Movie | Show => f.kind === itemKind)
    else if (group === WATCH) list = watchlist.filter((f) => f.kind === itemKind)
    else if (group.startsWith(LIST)) list = customLists.find((l) => l.id === group.slice(LIST.length))?.items.filter((f) => f.kind === itemKind) ?? []
    else if (group.startsWith(GENRE)) list = genres.find((g) => g.genre === group.slice(GENRE.length))?.items ?? []
    else list = groups.find((g) => g.name === group)?.items ?? []
    const terms = words(dq).split(' ').filter(Boolean)
    if (seen) list = list.filter((m) => !seen.has(m.id) && !(m as Movie).versions?.some((v) => seen.has(v.id)))
    if (terms.length) {
      // a big category is filtered from the search index (titles whose words start with the typed ones); small lists are just scanned
      const hits = list.length > 3000 ? matchingTitles(idx, kind, terms) : null
      if (hits) {
        const inGenre = group.startsWith(GENRE) ? new Set(list) : null // (the genre's own titles, to keep the matches that belong to it)
        const inGroup = group === ALL || group === RECENT ? () => true : inGenre ? (x: Movie | Show) => inGenre.has(x) : (x: Movie | Show) => x.group === group || !!x.groups?.includes(group)
        list = hits.filter(inGroup)
      } else list = list.filter((it) => matchScore(idx.key(it), terms) !== null)
    }
    if (group === RECENT) return list
    if (sort === 'added') return sorted(list, (a, b) => (b.added ?? 0) - (a.added ?? 0))
    if (sort === 'az') return sorted(list, (a, b) => collator.compare(a.name, b.name))
    return sorted(list, (a, b) => (b.rating ?? 0) - (a.rating ?? 0))
  }, [all, groups, genres, favs, watchlist, customLists, group, sort, itemKind, dq, idx, seen])

  if (!all.length && loadingLib) return <Loading />
  if (!all.length)
    return (
      <Empty
        icon={kind === 'movies' ? <Clapperboard className="size-8" /> : <Library className="size-8" />}
        title={kind === 'movies' ? 'No movies' : 'No series'}
        text="Your sources don't include any on-demand content yet. Xtream Codes accounts usually include Movies and Series."
      />
    )

  return (
    <div className="flex h-full gap-5 px-3 pb-3 pt-[136px] md:px-7 md:pb-7 md:pt-[92px]">
      <CategorySidebar items={cats} value={group} onChange={(k) => setGroup(kind, k)} layoutId={`${kind}-cat`} />
      <div className="glass flex min-w-0 flex-1 flex-col overflow-hidden rounded-[28px]">
        <div className="flex items-center justify-between px-7 pt-6">
          <div className="min-w-0">
            <h1 className="truncate text-[30px] font-bold leading-none tracking-[-0.035em]">{cats.find((c) => c.key === group)?.label ?? group}</h1>
            <p className="mt-1.5 text-[13px] text-fg/45">{items.length.toLocaleString()} {items.length === 1 ? 'title' : 'titles'}</p>
          </div>
          <label className="glass-thin ml-auto mr-3 flex h-10 w-full max-w-[260px] items-center gap-2 rounded-full px-4 focus-within:ring-2 focus-within:ring-[rgb(var(--accent-rgb))]">
            <Search className="size-4 shrink-0 text-fg/50" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && q && (e.stopPropagation(), setQ(''))}
              placeholder={kind === 'movies' ? 'Search movies' : 'Search series'}
              aria-label={kind === 'movies' ? 'Search movies' : 'Search series'}
              className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-fg/40"
            />
            {q && (
              <button aria-label="Clear search" onClick={() => setQ('')} className="text-fg/50 hover:text-fg">
                <X className="size-4" />
              </button>
            )}
          </label>
          {kind === 'movies' && (
            <button
              role="switch"
              aria-checked={hideSeen}
              onClick={() => setHideSeen(!hideSeen)}
              className={`h-9 shrink-0 rounded-full px-4 text-[13px] font-semibold transition-colors ${hideSeen ? 'bg-fg text-bg' : 'glass-thin text-fg/70 hover:text-fg'}`}
            >
              Hide watched
            </button>
          )}
          {group !== RECENT && (
            <Segmented
              layoutId={`${kind}-sort`}
              value={sort}
              onChange={setSort}
              options={[
                { value: 'added', label: 'Newest' },
                { value: 'az', label: 'A–Z' },
                { value: 'rating', label: 'Top Rated' }
              ]}
            />
          )}
        </div>
        {items.length ? (
          <PosterGrid
            items={items}
            resetKey={`${group}:${sort}:${q}:${hideSeen}`}
            render={(it, w) => <PosterCard key={it.id} name={it.name} poster={it.poster} rating={it.rating} width={w} onClick={() => openDetail(it)} onRemove={group === WATCH ? () => toggleWatchlist(it as Movie | Show) : undefined} />}
          />
        ) : (
          <Empty icon={group === WATCH ? <BookmarkCheck className="size-8" /> : <Heart className="size-8" />} title={q ? `No matches for “${q}”` : 'Nothing here yet'} text={q ? 'Try another title, or pick All in the sidebar.' : group === WATCH ? 'Add movies and series to your Watchlist from their detail page.' : 'Titles you favorite will show up here.'} />
        )}
      </div>
    </div>
  )
}
