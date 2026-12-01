import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Star } from 'lucide-react'
import type { Movie, Show } from '../../../shared/types'
import { artUrl, cleanName } from '../lib/format'
import { api, index, useApp } from '../store'

type Title = Movie | Show
type Style = 'cinematic' | 'wall' | 'clock'

const SLIDE_MS = 14_000
const TV = api.device === 'tv'
// left running for hours it is dimmed, then turns into the dim clock: a screen showing pictures all night wears out an OLED
const DIM_AFTER = 25 * 60_000
const CLOCK_AFTER = 90 * 60_000

/** Settings → Screensaver → Preview */
export const SCREENSAVER_NOW = 'lumen:screensaver'

/**
 * Not at random from the whole list (500k titles): a few hundred random picks, the ones with artwork and a decent rating,
 * and the newer ones twice as likely (what was added lately is what people want to be reminded of).
 */
function pick(n: number): Title[] {
  const idx = index()
  const lists = [idx.movies, idx.series].filter((l) => l.length)
  const out: Title[] = []
  const seen = new Set<string>()
  for (let tries = 0; tries < 2500 && out.length < n; tries++) {
    const list = lists[Math.floor(Math.random() * lists.length)] as Title[]
    // the last tenth of a list is the newest in most providers' lists
    const at = tries % 3 === 0 ? Math.floor(list.length * (0.9 + Math.random() * 0.1)) : Math.floor(Math.random() * list.length)
    const x = list[Math.min(at, list.length - 1)]
    if (!x?.poster || seen.has(x.id) || (x.rating ?? 0) < (tries < 1200 ? 6.5 : 0.1)) continue
    seen.add(x.id)
    out.push(x)
  }
  return out
}

const time = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const date = () => new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })

/** A clock that tells the time and moves a little every minute */
function useClock() {
  const [now, setNow] = useState({ t: time(), d: date() })
  useEffect(() => {
    const id = setInterval(() => setNow({ t: time(), d: date() }), 10_000)
    return () => clearInterval(id)
  }, [])
  return now
}

/** The average colour of the artwork, for a background that belongs to it (a blur is too heavy for a TV's graphics chip). null if the
    image can't be read: the caller falls back to a colour made from the title. */
function tintOf(src: string): Promise<[number, number, number] | null> {
  return new Promise((res) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = c.height = 8
        const g = c.getContext('2d')!
        g.drawImage(img, 0, 0, 8, 8)
        const d = g.getImageData(0, 0, 8, 8).data
        let r = 0, gr = 0, b = 0, n = 0
        for (let i = 0; i < d.length; i += 4) {
          // the dull dark and washed-out pixels would pull every tint to grey
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2])
          if (mx < 40 || mx - mn < 12) continue
          r += d[i]
          gr += d[i + 1]
          b += d[i + 2]
          n++
        }
        res(n ? [r / n, gr / n, b / n] : null)
      } catch {
        res(null) // the image server sent no permission to read it
      }
    }
    img.onerror = () => res(null)
    img.src = src
  })
}
const fallbackTint = (id: string): [number, number, number] => {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  const a = (h % 360) * (Math.PI / 180)
  return [110 + 80 * Math.cos(a), 110 + 80 * Math.cos(a + 2.1), 110 + 80 * Math.cos(a + 4.2)]
}
function useTint(art: string, id: string) {
  const [tint, setTint] = useState<[number, number, number]>(() => fallbackTint(id))
  useEffect(() => {
    let live = true
    void tintOf(art).then((c) => live && c && setTint(c))
    return () => void (live = false)
  }, [art])
  return tint
}

/** Keeps the next slide's artwork ready, so a slide never opens on an empty frame */
const preload = (t: Title | undefined) => {
  if (t?.poster) new Image().src = artUrl(t.poster, 780) ?? ''
  if (t?.kind === 'series' && t.backdrop) new Image().src = artUrl(t.backdrop, 1280) ?? ''
}

const CORNERS = ['bottom-10 right-14', 'bottom-10 left-14', 'top-10 right-14', 'top-10 left-14']

function Slide({ t, n, leaving }: { t: Title; n: number; leaving?: boolean }) {
  // each slide drifts its own way and sits somewhere else on the screen, which also spares OLED panels
  const look = useMemo(() => {
    const r = () => Math.random()
    return { dx: `${(r() * 4 - 2).toFixed(1)}%`, dy: `${(r() * 3 - 1.5).toFixed(1)}%`, right: n % 2 === 1 }
  }, [n])
  const art = artUrl(t.poster, 780)!
  const wide = t.kind === 'series' && t.backdrop ? artUrl(t.backdrop, 1280) : undefined
  const [r, g, b] = useTint(art, t.id)
  const c = (k: number) => `rgb(${Math.round(r * k)} ${Math.round(g * k)} ${Math.round(b * k)})`
  return (
    <div className={`${leaving ? 'ss-leaving' : 'ss-slide'} absolute inset-0 overflow-hidden`} style={{ background: `radial-gradient(130% 100% at ${look.right ? '80%' : '20%'} 25%, ${c(0.55)}, ${c(0.16)} 55%, #000)` }}>
      {/* a series' own wide picture, else the poster big and blurred (TVs: the colour above is the background) */}
      {(wide || (!TV && art)) && (
        <img
          src={wide ?? art}
          alt=""
          referrerPolicy="no-referrer"
          className={`ss-bg absolute inset-0 size-full object-cover ${wide ? '' : 'scale-125 blur-3xl saturate-150'}`}
          style={{ ['--ss-dx' as string]: look.dx, ['--ss-dy' as string]: look.dy }}
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/65" />
      <div className={`absolute inset-0 flex items-center gap-14 px-[8%] ${look.right ? 'flex-row-reverse' : ''}`}>
        <img src={art} alt="" referrerPolicy="no-referrer" className="ss-poster aspect-[2/3] h-[62%] shrink-0 rounded-[28px] object-cover shadow-[0_50px_100px_-20px_rgb(0_0_0/0.9)] ring-1 ring-white/15" />
        <div className="min-w-0 max-w-2xl text-white">
          <div className="ss-rise flex items-center gap-3 text-[13px] font-semibold uppercase tracking-[0.18em] text-white/60" style={{ ['--ss-delay' as string]: '0.5s' }}>
            <span>{t.kind === 'movie' ? 'Movie' : 'Series'}</span>
            {t.group && <span className="max-w-[16rem] truncate rounded-full bg-white/10 px-3 py-1 text-[11px] tracking-[0.1em]">{cleanName(t.group)}</span>}
          </div>
          <h2 className="ss-rise mt-3 text-[52px] font-[800] leading-[0.98] tracking-[-0.04em] [text-wrap:balance] 2xl:text-[72px]" style={{ ['--ss-delay' as string]: '0.7s' }}>
            {cleanName(t.name)}
          </h2>
          <div className="ss-rise mt-5 flex items-center gap-4 text-[18px] font-medium text-white/75" style={{ ['--ss-delay' as string]: '0.9s' }}>
            {t.year && <span>{t.year}</span>}
            {!!t.rating && (
              <span className="flex items-center gap-1.5">
                <Star className="size-4.5 fill-amber-300 text-amber-300" /> {t.rating.toFixed(1)}
              </span>
            )}
          </div>
          {t.plot && (
            <p className="ss-rise mt-6 line-clamp-4 text-[19px] leading-relaxed text-white/70" style={{ ['--ss-delay' as string]: '1.1s' }}>
              {t.plot}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

/** One title at a time: crossfades, artwork-coloured background, text that rises in, the clock in another corner every time */
function Cinematic({ titles }: { titles: Title[] }) {
  const [i, setI] = useState(0)
  const [prev, setPrev] = useState<number | null>(null)
  const { t: now } = useClock()
  useEffect(() => {
    preload(titles[(i + 1) % titles.length])
    preload(titles[(i + 2) % titles.length])
    const id = setTimeout(() => {
      setPrev(i)
      setI(i + 1)
      setTimeout(() => setPrev(null), 2000)
    }, SLIDE_MS)
    return () => clearTimeout(id)
  }, [i, titles])
  return (
    <>
      {prev !== null && <Slide key={`out:${prev}`} t={titles[prev % titles.length]} n={prev} leaving />}
      <Slide key={`in:${i}`} t={titles[i % titles.length]} n={i} />
      <div className={`absolute ${CORNERS[i % CORNERS.length]} text-[34px] font-light tabular-nums tracking-tight text-white/70`}>{now}</div>
      <div className="absolute inset-x-0 bottom-0 flex justify-center gap-2 pb-5">
        {titles.slice(0, 12).map((_, k) => (
          <span key={k} className={`h-1 rounded-full bg-white ${k === i % Math.min(12, titles.length) ? 'w-6 opacity-70' : 'w-1.5 opacity-20'}`} />
        ))}
      </div>
    </>
  )
}

/** Columns of posters drifting up and down, with the clock in the middle */
function Wall({ titles }: { titles: Title[] }) {
  const { t: now, d } = useClock()
  const cols = TV ? 5 : 6
  const columns = useMemo(() => {
    const out: Title[][] = Array.from({ length: cols }, () => [])
    titles.forEach((t, k) => out[k % cols].push(t))
    // the column repeated, so it can loop without a jump (and is long enough for the screen even with a small library)
    const reps = titles.length < 30 ? 4 : 2
    return out.map((c) => (c.length ? Array.from({ length: reps }, () => c).flat() : c))
  }, [titles, cols])
  // the clock moves between spots (nothing stays lit in one place for hours)
  const [spot, setSpot] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setSpot((s) => s + 1), 60_000)
    return () => clearInterval(id)
  }, [])
  const SPOTS = ['items-center justify-center', 'items-start justify-start pl-[8%] pt-[10%]', 'items-end justify-end pr-[8%] pb-[10%]', 'items-start justify-end pr-[8%] pt-[10%]', 'items-end justify-start pl-[8%] pb-[10%]']
  return (
    <>
      {/* (an inline transform: Tailwind's rotate and scale utilities use properties a 2021 TV can't parse) */}
      <div className="absolute inset-0 flex gap-4 px-4" style={TV ? undefined : { transform: 'rotate(-6deg) scale(1.35)' }}>
        {columns.map((col, k) => (
          <div key={k} className="min-w-0 flex-1 overflow-hidden">
            <div className={`${k % 2 ? 'ss-down' : 'ss-up'} flex flex-col gap-4`} style={{ ['--ss-time' as string]: `${110 + k * 17}s` }}>
              {col.map((t, j) => (
                <img key={`${t.id}:${j}`} src={artUrl(t.poster, 342)} alt="" referrerPolicy="no-referrer" className="aspect-[2/3] w-full rounded-2xl bg-white/5 object-cover" />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="absolute inset-0 bg-black/55" />
      <div className={`absolute inset-0 flex ${SPOTS[spot % SPOTS.length]}`}>
        <div className="rounded-[40px] bg-black/60 px-14 py-8 text-center text-white shadow-[0_40px_120px_-20px_rgb(0_0_0/0.9)] ring-1 ring-white/10">
          <div className="text-[96px] font-extralight leading-none tabular-nums tracking-tight 2xl:text-[132px]">{now}</div>
          <div className="mt-3 text-[20px] font-medium capitalize text-white/60">{d}</div>
        </div>
      </div>
    </>
  )
}

/** Only a dim clock, in a different place every minute: for the night, and what it turns into after hours */
function ClockOnly() {
  const { t: now, d } = useClock()
  const [at, setAt] = useState({ x: 50, y: 50 })
  useEffect(() => {
    const move = () => setAt({ x: 22 + Math.random() * 56, y: 25 + Math.random() * 50 })
    move()
    const id = setInterval(move, 60_000)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="ss-fade absolute -translate-x-1/2 -translate-y-1/2 text-center text-white/40" style={{ left: `${at.x}%`, top: `${at.y}%` }}>
      <div className="text-[110px] font-thin leading-none tabular-nums tracking-tight 2xl:text-[170px]">{now}</div>
      <div className="mt-3 text-[20px] font-light capitalize tracking-wide text-white/30">{d}</div>
    </div>
  )
}

/** Full-screen artwork slideshow. Any key press, click or real mouse movement ends it (and is not passed on). */
export function Screensaver({ onWake }: { onWake: () => void }) {
  const style = useApp((s) => s.settings.screensaverStyle) as Style | undefined
  const [titles] = useState(() => pick(48))
  const [age, setAge] = useState(0)

  useEffect(() => {
    const born = Date.now()
    const tick = setInterval(() => setAge(Date.now() - born), 30_000)
    let lx = -1, ly = -1
    const wake = (e: Event) => {
      // the click or key that started a preview is still arriving
      if (Date.now() - born < 800) return
      if (e instanceof PointerEvent && e.type === 'pointermove') {
        // a mouse resting on the desk reports tiny moves: the first one only says where it is
        if (lx < 0) return void ((lx = e.clientX), (ly = e.clientY))
        if (Math.hypot(e.clientX - lx, e.clientY - ly) <= 6) return
      }
      e.stopPropagation()
      e.preventDefault()
      onWake()
    }
    const evs = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const
    for (const ev of evs) window.addEventListener(ev, wake, { capture: true, passive: false })
    return () => {
      clearInterval(tick)
      for (const ev of evs) window.removeEventListener(ev, wake, { capture: true })
    }
  }, [onWake])

  const mode: Style = age >= CLOCK_AFTER || !titles.length ? 'clock' : (style ?? 'cinematic')
  return (
    <div data-ss className="fixed inset-0 z-[200] cursor-none overflow-hidden bg-black" role="presentation">
      {mode === 'cinematic' && <Cinematic titles={titles} />}
      {mode === 'wall' && <Wall titles={titles} />}
      {mode === 'clock' && <ClockOnly />}
      {/* a screen left on for hours gets dimmer */}
      <div className="ss-fade pointer-events-none absolute inset-0 bg-black" style={{ opacity: mode !== 'clock' && age >= DIM_AFTER ? 0.45 : 0 }} />
    </div>
  )
}

/**
 * True once nothing was touched for `mins` minutes. Playing something counts as being there: the screensaver
 * never starts while a video is open (a paused film can be left for a while).
 */
export function useIdle(mins: number): [boolean, () => void] {
  const [idle, setIdle] = useState(false)
  // the wake-up key press is swallowed (see Screensaver), so the timer is restarted here, or it would start again at once
  const last = useRef(Date.now())
  const playing = useApp((s) => !!s.player)
  const hasArt = useApp((s) => !!s.library?.movies.length || !!s.library?.series.length || !!s.library?.parts)
  useEffect(() => {
    if (!mins || playing || !hasArt) return setIdle(false)
    last.current = Date.now()
    const touch = () => (last.current = Date.now())
    const evs = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const
    for (const ev of evs) window.addEventListener(ev, touch, { passive: true })
    const timer = setInterval(() => Date.now() - last.current >= mins * 60_000 && setIdle(true), 5000)
    return () => {
      clearInterval(timer)
      for (const ev of evs) window.removeEventListener(ev, touch)
    }
  }, [mins, playing, hasArt])
  // "Preview" in Settings starts it at once (also when it is set to Off)
  useEffect(() => {
    const now = () => !useApp.getState().player && setIdle(true)
    window.addEventListener(SCREENSAVER_NOW, now)
    return () => window.removeEventListener(SCREENSAVER_NOW, now)
  }, [])
  const wake = useCallback(() => ((last.current = Date.now()), setIdle(false)), [])
  return [idle, wake]
}
