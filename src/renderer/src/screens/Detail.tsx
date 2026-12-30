import { cleanGenres } from '../lib/genres'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronLeft, Clapperboard, Download, EyeOff, ExternalLink, Heart, ListPlus, Play, Plus, RotateCcw, Share2, Star } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DownloadRequest, Episode, MediaInfo, Movie, Show } from '../../../shared/types'
import { PosterCard } from '../components/Cards'
import { DownloadSheet, type Choice } from '../components/DownloadSheet'
import { Img } from '../components/Img'
import { ListSheet } from '../components/ListSheet'
import { Row } from '../components/Row'
import { Button, IconButton, Spinner } from '../components/ui'
import { shareCard } from '../lib/card'
import { artUrl, cleanName, duration } from '../lib/format'
import { pickVersion } from '../lib/quality'
import { sheetSpring, softSpring, spring } from '../lib/motion'
import { useRatings } from '../lib/ratings'
import { markSeen } from '../lib/seen'
import { useSimilar, useTrailer } from '../lib/tmdb'
import { api, closeDetail, mediaInfo, listsOf, setTab, startDownloads, historyFor, historyOfTitle, inWatchlist, index, isFavorite, openDetail, openPerson, playEpisode, playMovie, removeHistory, resumable, urlOf, setAmbient, toast, toggleFavorite, toggleWatchlist, useApp } from '../store'

function Score({ label, short, value, className, title }: { label: string; short?: string; value: string; className: string; title?: string }) {
  return (
    <span className="flex items-center gap-1.5" title={title} aria-label={`${label} ${value}`}>
      <span className={`rounded-[5px] px-1.5 py-px text-[11px] font-extrabold tracking-[-0.01em] ${className}`}>{short ?? label}</span>
      <span className="font-semibold text-fg/85">{value}</span>
    </span>
  )
}

/** "Tom Hanks, Tim Allen" as buttons that open the person's page */
const NAMES_MAX = 14
function People({ label, names, role }: { label: string; names: string; role: 'actor' | 'director' }) {
  const list = [...new Set(names.split(/[,/;]|\band\b/).map((n) => n.trim()).filter((n) => n.length > 1))].slice(0, NAMES_MAX)
  if (!list.length) return null
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
      <span className="mr-1 font-semibold text-fg/70">{label}</span>
      {list.map((n) => (
        <button key={n} onClick={() => openPerson(n, role)} className="glass-thin rounded-full px-3 py-1 text-[12.5px] font-medium text-fg/80 transition-colors hover:text-fg focus-visible:text-fg">
          {n}
        </button>
      ))}
    </div>
  )
}

/** Windows: the download of one episode */
export const episodeRequest = (show: Show, ep: Episode): DownloadRequest => ({
  id: `${show.id}:${ep.id}`,
  kind: 'episode',
  title: show.name,
  subtitle: `S${ep.season} · E${ep.episode}  ${ep.title.includes(show.name) ? '' : ep.title}`.trim(),
  poster: show.poster,
  parentId: show.id,
  url: ep.url
})

function EpisodeDownload({ show, ep }: { show: Show; ep: Episode }) {
  const d = useApp((s) => s.downloads?.items.find((x) => x.id === `${show.id}:${ep.id}`))
  const pct = d?.size ? Math.round((d.received / d.size) * 100) : 0
  const label = !d ? 'Download episode' : d.state === 'done' ? 'Downloaded' : d.state === 'error' ? `Download failed: ${d.error}` : `Downloading ${pct}%`
  return (
    <IconButton
      label={label}
      onClick={() => (d ? (closeDetail(), setTab('downloads')) : void startDownloads([episodeRequest(show, ep)]))}
      className="absolute right-3 top-3 z-10 size-9 bg-black/55 text-white"
    >
      {d?.state === 'done' ? <Check className="size-4" /> : d && d.state !== 'error' ? <span className="text-[10px] font-bold tabular-nums">{pct}</span> : <Download className="size-4" />}
    </IconButton>
  )
}

function EpisodeCard({ show, ep, episodes, art }: { show: Show; ep: Episode; episodes: Episode[]; art?: string }) {
  const h = useApp((s) => s.history.find((x) => x.id === `${show.id}:${ep.id}`))
  return (
    <div className="relative">
    {api.downloads && <EpisodeDownload show={show} ep={ep} />}
    <motion.button
      // layout animations measure every card on each render: not on TVs
      layout={api.device !== 'tv'}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ scale: 1.035 }}
      whileFocus={{ scale: 1.035 }}
      transition={spring}
      onClick={() => playEpisode(show, ep, episodes)}
      className="card card-row group glass-thin flex size-full flex-col overflow-hidden rounded-[22px] text-left"
    >
      <div className="relative aspect-video overflow-hidden">
        <Img src={ep.still || art} name={ep.title} size={780} className="size-full" />
        <div className="absolute inset-0 grid place-items-center bg-black/0 transition group-hover:bg-black/30 group-focus:bg-black/30">
          <span className="grid size-12 scale-75 place-items-center rounded-full bg-white/90 opacity-0 shadow-xl transition group-hover:scale-100 group-hover:opacity-100 group-focus:scale-100 group-focus:opacity-100">
            <Play className="ml-0.5 size-5 fill-black text-black" />
          </span>
        </div>
        {h && h.duration > 0 && (
          <div className="absolute inset-x-3 bottom-3 h-1 overflow-hidden rounded-full bg-white/25">
            <div className="h-full bg-white" style={{ width: `${Math.min(100, (h.position / h.duration) * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="p-4">
        <div className="text-[11.5px] font-bold uppercase tracking-[0.1em] text-fg/45">
          Episode {ep.episode}
          {ep.duration && <span className="ml-2 font-medium normal-case tracking-normal">{ep.duration}</span>}
        </div>
        <div className="mt-1 line-clamp-1 text-[14.5px] font-semibold tracking-[-0.01em]">{ep.title}</div>
        {ep.plot && <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed text-fg/55">{ep.plot}</p>}
      </div>
    </motion.button>
    </div>
  )
}

export default function Detail({ item }: { item: Movie | Show }) {
  const [info, setInfo] = useState<MediaInfo>({})
  // starts true when there are provider details to fetch, so nothing (like the ratings lookup) runs on half the data
  const [loading, setLoading] = useState(() => !!(item.kind === 'movie' ? item.versions?.[0]?.vodId ?? item.vodId : item.versions?.[0]?.seriesId ?? item.seriesId))
  const [season, setSeason] = useState<number>()
  /** Merged duplicates: which copy to play (0 = the best one) */
  const quality = useApp((s) => s.settings.quality)
  const [ver, setVer] = useState(() => pickVersion(item.versions, quality))
  useApp((s) => s.favorites)
  useApp((s) => s.watchlist)
  const customLists = useApp((s) => s.customLists)
  const profile = useApp((s) => s.activeProfile)
  const inLists = listsOf(customLists, profile).filter((l) => l.items.some((x) => x.id === item.id)).length
  const [listSheet, setListSheet] = useState(false)
  const history = useApp((s) => s.history)
  const dl = useApp((s) => (api.downloads && item.kind === 'movie' ? s.downloads?.items.find((d) => d.id === item.id) : undefined))
  const [sheet, setSheet] = useState<Choice[] | null>(null)

  // details (and a series' episodes) of the chosen copy
  const picked = item.versions?.[ver]
  useEffect(() => {
    const xtId = item.kind === 'movie' ? picked?.vodId ?? item.vodId : picked?.seriesId ?? item.seriesId
    if (!xtId) return
    let live = true
    setLoading(true)
    mediaInfo(picked?.sourceId ?? item.sourceId, item.kind, xtId)
      .then((i) => live && setInfo(i))
      .catch((e) => toast(`Couldn't load details: ${e.message}`))
      .finally(() => setLoading(false))
    return () => void (live = false)
  }, [item, ver]) // eslint-disable-line react-hooks/exhaustive-deps

  const art = info.backdrop || (item.kind === 'series' ? item.backdrop : undefined) || info.poster || item.poster
  const wideArt = !!(info.backdrop || (item.kind === 'series' && item.backdrop))
  // TVs: a portrait poster isn't blown up and blurred into a backdrop (a huge filter); masks are skipped too
  const tv = api.device === 'tv'
  useEffect(() => {
    setAmbient(art)
  }, [art])

  const episodes = useMemo(() => (item.kind === 'series' ? info.episodes ?? item.episodes ?? [] : []), [item, info])
  const seasons = useMemo(() => [...new Set(episodes.map((e) => e.season))].sort((a, b) => a - b), [episodes])
  const curSeason = season ?? seasons[0]
  const seasonEps = episodes.filter((e) => e.season === curSeason)

  // what TMDB recommends after this title (when a TMDB key is set), otherwise the same category
  const recommended = useSimilar(loading ? null : item, info.imdbId)
  const trailer = useTrailer(loading ? null : item, info.imdbId)
  // opening a series clears its "new episodes" badge
  useEffect(() => {
    if (item.kind === 'series') markSeen([item.id, ...(item.versions ?? []).map((v) => v.id)])
  }, [item])
  const similar = useMemo(() => {
    if (recommended.length) return recommended
    const idx = index()
    const groups = item.kind === 'movie' ? idx.movieGroups : idx.seriesGroups
    return ((groups.find((g) => g.name === item.group)?.items ?? []) as (Movie | Show)[]).filter((x) => x.id !== item.id).slice(0, 24)
  }, [item, recommended])

  const fav = isFavorite(item.id)
  const plot = info.plot || item.plot
  const rating = info.rating || item.rating
  const year = info.year || item.year
  // real ratings once the provider's details (original title, IMDb id) are in
  const real = useRatings(loading ? null : { kind: item.kind, title: info.originalName || cleanName(item.name), year, imdbId: info.imdbId })
  const movieH = item.kind === 'movie' ? historyFor(item.id) : undefined
  // Series: continue from the most recently watched episode
  const lastEp = item.kind === 'series' ? history.find((h) => h.parentId === item.id || h.id.startsWith(`${item.id}:`)) : undefined
  const nextEp = lastEp && episodes.find((e) => `${item.id}:${e.id}` === lastEp.id)

  const versions = item.versions
  // keep the merged id so resume/history work whichever copy you pick
  const movie = item.kind === 'movie' && versions?.[ver] ? { ...item, url: versions[ver].url, sourceId: versions[ver].sourceId, vodId: versions[ver].vodId, ext: versions[ver].ext } : item
  // the remote starts on Play; for a series that is once its episodes have loaded (it's disabled until then)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = root.current
    if (el && !el.contains(document.activeElement)) el.querySelector<HTMLElement>('[data-nav-default]:not([disabled])')?.focus({ preventScroll: true })
  }, [episodes.length])

  const playMain = () => {
    if (movie.kind === 'movie') return playMovie(movie)
    const ep = nextEp ?? episodes[0]
    if (ep && item.kind === 'series') playEpisode(item, ep, episodes)
  }
  // Windows: save the film. With several copies, the sheet shows each one's size so the smallest can be picked.
  const download = () => {
    if (item.kind !== 'movie') return
    const copies = (item.versions?.length ? item.versions : [undefined]).map((v, i, all) => ({
      label: v ? (all.findIndex((w) => w!.label === v.label) === i ? v.label : `${v.label} (${i + 1})`) : cleanName(item.name),
      url: urlOf(v ? { ...item, url: v.url, sourceId: v.sourceId, vodId: v.vodId, ext: v.ext } : item)
    }))
    const go = (i: number) => startDownloads([{ id: item.id, kind: 'movie', title: item.name, poster: item.poster, url: copies[i].url }])
    if (copies.length === 1) return void go(0)
    setSheet(copies)
    sheetPick.current = go
  }
  const sheetPick = useRef<(i: number) => void>(() => {})
  const vlc = async () => {
    const url = movie.kind === 'movie' ? urlOf(movie) : (nextEp ?? episodes[0])?.url
    if (!url) return
    const r = await api.openInVlc(url, item.name)
    if (!r.ok) toast(r.error!)
  }

  return (
    <motion.div
      ref={root}
      data-nav-scope
      className="fixed inset-0 z-20 overflow-y-auto overflow-x-hidden bg-[var(--app-bg)]"
      initial={{ opacity: 0, y: 60 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 40 }}
      transition={sheetSpring}
    >
      <div className="relative min-h-[calc(var(--vh,1vh)*88)]">
        <motion.div className={`absolute inset-0 overflow-hidden ${tv ? '' : '[mask-image:linear-gradient(to_bottom,black_50%,transparent)]'}`} initial={{ scale: 1.08 }} animate={{ scale: 1 }} transition={{ duration: 1.6, ease: [0.2, 0.7, 0.2, 1] }}>
          {art && (!tv || wideArt) && <img src={artUrl(art, 1280)} alt="" referrerPolicy="no-referrer" className={`size-full object-cover object-[center_20%] ${info.backdrop || (item.kind === 'series' && item.backdrop) ? '' : 'scale-110 blur-2xl saturate-150'}`} onError={(e) => (e.currentTarget.style.display = 'none')} />}
        </motion.div>
        <div className="absolute inset-0 bg-gradient-to-r from-[rgb(var(--base-rgb)/0.92)] via-[rgb(var(--base-rgb)/0.76)] to-[rgb(var(--base-rgb)/0.15)]" />
        <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[rgb(var(--base-rgb)/0.55)] to-transparent" />
        {tv && <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[rgb(var(--base-rgb))] to-transparent" />}

        <div className="relative flex items-end gap-12 px-14 pb-14 pt-32">
          <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ ...softSpring, delay: 0.08 }} className="halo min-w-0 max-w-3xl flex-1">
            <IconButton label="Back" onClick={closeDetail} className="mb-8 size-11">
              <ChevronLeft className="size-5" />
            </IconButton>
            <div className="mb-3 text-[12px] font-semibold uppercase tracking-[0.14em] text-fg/55">{item.group}</div>
            <h1 className="text-[40px] font-[800] lg:text-[56px] 2xl:text-[72px] leading-[0.95] tracking-[-0.045em] [text-wrap:balance]">{cleanName(item.name)}</h1>
            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] font-medium text-fg/65">
              {year && <span>{year}</span>}
              {real ? (
                <>
                  {!!real.imdb && <Score label="IMDb" className="bg-[#f5c518] text-black" value={real.imdb.toFixed(1)} title={real.votes ? `${real.votes.toLocaleString()} votes` : undefined} />}
                  {real.rt !== undefined && <Score label="Rotten Tomatoes" short="RT" className="bg-[#fa320a] text-white" value={`${real.rt}%`} />}
                  {real.meta !== undefined && <Score label="Metacritic" short="MC" className={real.meta >= 61 ? 'bg-[#66cc33] text-black' : real.meta >= 40 ? 'bg-[#ffcc33] text-black' : 'bg-[#ff0000] text-white'} value={String(real.meta)} />}
                </>
              ) : (
                !!rating && (
                  <span className="flex items-center gap-1">
                    <Star className="size-3.5 fill-amber-300 text-amber-300" /> {rating.toFixed(1)}
                  </span>
                )
              )}
              {info.duration && <span>{info.duration}</span>}
              {cleanGenres(info.genre).length > 0 ? <span className="text-fg/50">{cleanGenres(info.genre).join(' · ')}</span> : info.genre && <span className="text-fg/50">{info.genre}</span>}
              {item.kind === 'series' && seasons.length > 0 && <span>{seasons.length} Season{seasons.length > 1 ? 's' : ''}</span>}
              {loading && <Spinner className="size-4 text-fg/40" />}
            </div>
            {versions && (
              <div className="mt-5 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Version">
                <span className="mr-1 text-[12px] font-semibold uppercase tracking-[0.14em] text-fg/50">{versions.length} versions</span>
                {versions.map((v, i) => (
                  <button
                    key={v.id}
                    role="radio"
                    aria-checked={i === ver}
                    onClick={() => (setVer(i), setSeason(undefined))}
                    className={`h-9 rounded-full px-4 text-[13px] font-semibold transition-colors ${i === ver ? 'bg-fg text-bg' : 'glass-thin text-fg/70 hover:text-fg'}`}
                  >
                    {versions.findIndex((w) => w.label === v.label) === i ? v.label : `${v.label} (${i + 1})`}
                  </button>
                ))}
              </div>
            )}
            {plot && <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-fg/80">{plot}</p>}
            {(info.cast || info.director) && (
              <div className="mt-4 max-w-2xl space-y-2 text-[13px] text-fg/50">
                {info.director && <People label="Director" names={info.director} role="director" />}
                {info.cast && <People label="Cast" names={info.cast} role="actor" />}
              </div>
            )}
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button variant="primary" size="lg" autoFocus data-nav-default icon={<Play className="size-5 fill-current" />} onClick={playMain} disabled={item.kind === 'series' && !episodes.length}>
                {item.kind === 'movie'
                  ? resumable(movieH) ? `Resume · ${duration(movieH!.duration - movieH!.position)} left` : 'Play'
                  : nextEp ? `Continue S${nextEp.season} E${nextEp.episode}` : 'Play S1 E1'}
              </Button>
              {item.kind === 'movie' && resumable(movieH) && (
                <Button size="lg" icon={<RotateCcw className="size-4.5" />} onClick={() => movie.kind === 'movie' && playMovie(movie, true)}>
                  From Beginning
                </Button>
              )}
              <Button size="lg" icon={inWatchlist(item.id) ? <Check className="size-5" /> : <Plus className="size-5" />} onClick={() => toggleWatchlist(item)}>
                {inWatchlist(item.id) ? 'In Watchlist' : 'Watchlist'}
              </Button>
              <Button size="lg" icon={inLists ? <Check className="size-5" /> : <ListPlus className="size-5" />} onClick={() => setListSheet(true)}>
                {inLists ? `In ${inLists} ${inLists === 1 ? 'list' : 'lists'}` : 'Save to list'}
              </Button>
              {api.device !== 'tv' && (
                <IconButton
                  label="Share as card"
                  className="size-13"
                  onClick={() =>
                    void shareCard({ title: cleanName(item.name), meta: [item.year, item.rating ? `★ ${item.rating.toFixed(1)}` : '', info.genre ?? item.group].filter(Boolean).join(' · '), poster: info.poster || item.poster })
                      .then((r) => toast(r === 'copied' ? 'Card copied: paste it into a chat' : 'Card saved as a picture'))
                      .catch(() => toast("Couldn't make the card"))
                  }
                >
                  <Share2 className="size-5" />
                </IconButton>
              )}
              <IconButton label={fav ? 'Remove from Favorites' : 'Add to Favorites'} className="size-13" onClick={() => toggleFavorite(item)}>
                <Heart className={`size-5 ${fav ? 'fill-rose-400 text-rose-400' : ''}`} />
              </IconButton>
              {trailer && api.device !== 'tv' && (
                <Button size="lg" icon={<Clapperboard className="size-5" />} onClick={() => window.open(`https://www.youtube.com/watch?v=${trailer.key}`, '_blank', 'noopener')}>
                  Trailer
                </Button>
              )}
              {api.downloads && item.kind === 'movie' && (
                <Button size="lg" icon={dl?.state === 'done' ? <Check className="size-5" /> : <Download className="size-5" />} onClick={dl ? () => (closeDetail(), setTab('downloads')) : download}>
                  {!dl ? 'Download' : dl.state === 'done' ? 'Downloaded' : dl.state === 'error' ? 'Download failed' : dl.state === 'paused' ? 'Paused' : dl.state === 'queued' ? 'Queued' : `Downloading ${dl.size ? Math.round((dl.received / dl.size) * 100) : 0}%`}
                </Button>
              )}
              {history.some((h) => resumable(h) && historyOfTitle(item).includes(h)) && (
                <Button size="lg" icon={<EyeOff className="size-4.5" />} onClick={() => (removeHistory(historyOfTitle(item).map((h) => h.id)), toast(`Removed “${cleanName(item.name)}” from Continue Watching`))}>
                  Remove from Continue Watching
                </Button>
              )}
              {api.device === 'desktop' && (
                <IconButton label="Open in VLC" className="size-13" onClick={vlc}>
                  <ExternalLink className="size-5" />
                </IconButton>
              )}
            </div>
          </motion.div>
          <motion.div
            initial={{ opacity: 0, y: 40, rotate: 2 }}
            animate={{ opacity: 1, y: 0, rotate: 0 }}
            transition={{ ...softSpring, delay: 0.15 }}
            className="hidden w-[260px] shrink-0 overflow-hidden rounded-[28px] shadow-[0_50px_100px_-20px_rgb(0_0_0/0.85)] ring-1 ring-white/15 xl:block"
          >
            <Img src={info.poster || item.poster} name={item.name} className="aspect-[2/3] w-full" />
          </motion.div>
        </div>
      </div>

      {item.kind === 'series' && (
        <section className="relative px-14 pb-20">
          {seasons.length > 1 && (
            <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto py-1">
              {seasons.map((s) => (
                <button
                  key={s}
                  onClick={() => setSeason(s)}
                  className={`relative h-10 shrink-0 rounded-full px-5 text-[13.5px] font-semibold transition-colors ${s === curSeason ? 'text-bg' : 'glass-thin text-fg/70 hover:text-fg'}`}
                >
                  {s === curSeason && <motion.span layoutId="season-pill" transition={spring} className="absolute inset-0 rounded-full bg-fg" />}
                  <span className="relative">Season {s}</span>
                </button>
              ))}
            </div>
          )}
          {api.downloads && seasonEps.length > 0 && (
            <div className="mb-5 flex justify-end">
              <Button icon={<Download className="size-4" />} onClick={() => startDownloads(seasonEps.map((ep) => episodeRequest(item, ep)))}>
                Download {seasons.length > 1 ? `season ${curSeason}` : 'all episodes'}
              </Button>
            </div>
          )}
          {loading && !episodes.length ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-6">
              {Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton aspect-[16/12] rounded-[22px]" />)}
            </div>
          ) : !episodes.length ? (
            <p className="text-fg/50">No episodes available.</p>
          ) : (
            <AnimatePresence mode="popLayout">
              <motion.div key={curSeason} className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-6">
                {seasonEps.map((ep) => <EpisodeCard key={ep.id} show={item} ep={ep} episodes={episodes} art={art} />)}
              </motion.div>
            </AnimatePresence>
          )}
        </section>
      )}

      {similar.length > 0 && (
        <div className="relative pb-12">
          <Row title={recommended.length ? 'Recommended' : 'More Like This'}>
            {similar.map((it) => <PosterCard key={it.id} name={it.name} poster={it.poster} rating={it.rating} onClick={() => openDetail(it)} />)}
          </Row>
        </div>
      )}
      <AnimatePresence>
        {listSheet && <ListSheet item={item} onClose={() => setListSheet(false)} />}
        {sheet && <DownloadSheet title={cleanName(item.name)} choices={sheet} selected={Math.min(ver, sheet.length - 1)} onPick={(i) => sheetPick.current(i)} onClose={() => setSheet(null)} />}
      </AnimatePresence>
    </motion.div>
  )
}
