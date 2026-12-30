import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Star } from 'lucide-react'
import type { Movie, Show } from '../../../shared/types'
import { artUrl, cleanName } from '../lib/format'
import { api, index, useApp } from '../store'

type Title = Movie | Show
type Style = 'cinematic' | 'wall' | 'clock'

const SLIDE_MS = 15_000
const FADE_MS = 1800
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

type Tint = [number, number, number]
const rgb = ([r, g, b]: Tint, k: number, a = 1) => `rgba(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k)}, ${a})`

/** An image that has arrived, or null (missing, broken or too slow): a slide never opens on an empty frame */
function load(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((res) => {
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    const giveUp = setTimeout(() => res(null), 8000)
    img.onload = () => (clearTimeout(giveUp), res(img))
    img.onerror = () => (clearTimeout(giveUp), res(null))
    img.src = src
  })
}

interface Art {
  t: Title
  poster: HTMLImageElement | null
  /** a series' own wide picture */
  wide: HTMLImageElement | null
  tint: Tint
}

async function loadArt(t: Title): Promise<Art | null> {
  const src = artUrl(t.poster, 780)!
  const [poster, wide] = await Promise.all([load(src), load(t.kind === 'series' ? artUrl(t.backdrop, 1280) : undefined)])
  if (!poster && !wide) return null
  const tint = await Promise.race([tintOf(src), new Promise<null>((res) => setTimeout(() => res(null), 1500))])
  return { t, poster, wide, tint: tint ?? fallbackTint(t.id) }
}

/*
 * The two pictures below are drawn ONCE into a canvas and then only moved by the graphics chip. That gives a soft
 * background and a feathered edge without a blur, filter or mask, which a 2021 TV can't afford. (Drawing needs no
 * permission from the image server, only reading does.)
 */

/** The artwork out of focus: shrunk step by step to a few pixels and grown back the same way */
function Soft({ img, className }: { img: HTMLImageElement; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const out = ref.current
    if (!out) return
    let src: HTMLImageElement | HTMLCanvasElement = img
    // the middle of the picture, in the screen's shape
    let sw = img.naturalWidth, sh = (sw * 9) / 16
    if (sh > img.naturalHeight) (sh = img.naturalHeight), (sw = (sh * 16) / 9)
    let sx = (img.naturalWidth - sw) / 2, sy = (img.naturalHeight - sh) / 2
    for (const w of [128, 64, 32, 16, 32, 64, 128, 256]) {
      const c = w === 256 ? out : document.createElement('canvas')
      c.width = w
      c.height = (w * 9) / 16
      c.getContext('2d')?.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height)
      src = c
      sx = sy = 0
      sw = c.width
      sh = c.height
    }
  }, [img])
  return <canvas ref={ref} className={className} />
}

/** The poster as tall as the screen, melting into the background on its inner side */
function KeyArt({ img, left }: { img: HTMLImageElement; left: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current
    const g = c?.getContext('2d')
    if (!c || !g) return
    c.height = Math.min(img.naturalHeight, 1170)
    c.width = Math.round((c.height * img.naturalWidth) / img.naturalHeight)
    g.drawImage(img, 0, 0, c.width, c.height)
    g.globalCompositeOperation = 'destination-in'
    const fade = g.createLinearGradient(left ? c.width : 0, 0, left ? 0 : c.width, 0)
    fade.addColorStop(0, 'rgba(0,0,0,0)')
    fade.addColorStop(0.2, 'rgba(0,0,0,0.35)')
    fade.addColorStop(0.55, '#000')
    g.fillStyle = fade
    g.fillRect(0, 0, c.width, c.height)
  }, [img, left])
  return <canvas ref={ref} className={`ss-art absolute top-0 h-full ${left ? 'left-0' : 'right-0'}`} />
}

/*
 * Sizes in hundredths of the screen's width (u) and height (v), measured: on TVs that ignore the viewport the page is
 * zoomed, and CSS vw/vh would then come out too big.
 */
const u = (k: number) => `calc(var(--u) * ${k})`
const v = (k: number) => `calc(var(--v) * ${k})`
const delay = (s: number) => ({ animationDelay: `${s}s` })
/** long titles are set smaller so they stay on two or three lines */
const titleSize = (name: string) => u(name.length > 34 ? 3.4 : name.length > 18 ? 4.5 : 6.2)

function Slide({ art, n, leaving, now, day }: { art: Art; n: number; leaving: boolean; now: string; day: string }) {
  const { t, poster, wide, tint } = art
  // every other slide is mirrored, and the text and clock trade top and bottom every second one: nothing sits in one place
  const flip = n % 2 === 1
  const high = n % 4 >= 2
  const name = cleanName(t.name)
  // a small picture blown up to the height of the screen looks bad: it is shown framed instead
  const big = !!poster && poster.naturalHeight >= 700
  const side = flip ? { right: '6%' } : { left: '6%' }
  const drift = { ['--ss-dx' as string]: flip ? '1.6%' : '-1.6%', ['--ss-dy' as string]: high ? '1.2%' : '-1.2%' }
  return (
    <div className={`${leaving ? 'ss-leaving' : 'ss-slide'} absolute inset-0 overflow-hidden`} style={{ background: rgb(tint, 0.14), ...drift }}>
      {wide ? (
        <img src={wide.src} alt="" referrerPolicy="no-referrer" className="ss-art absolute inset-0 size-full object-cover" />
      ) : (
        <>
          <Soft img={poster!} className="ss-ambient absolute inset-0 size-full" />
          <div className="absolute inset-0" style={{ background: `radial-gradient(90% 110% at ${flip ? '22%' : '78%'} 45%, ${rgb(tint, 0.75, 0.3)}, ${rgb(tint, 0.2, 0.72)} 55%, rgba(0,0,0,0.88))` }} />
          {big ? (
            <KeyArt img={poster!} left={flip} />
          ) : (
            <img src={poster!.src} alt="" referrerPolicy="no-referrer" className="ss-art absolute rounded-3xl ring-1 ring-white/15" style={{ height: '70%', top: '15%', [flip ? 'left' : 'right']: '9%' }} />
          )}
        </>
      )}
      <div className={`absolute inset-0 ${flip ? 'ss-scrim-r' : 'ss-scrim-l'} ${wide ? '' : 'opacity-60'}`} />
      <div className={`absolute inset-0 ${high ? 'ss-scrim-t' : 'ss-scrim-b'}`} />

      <div className="ss-words absolute inset-0 text-white">
        <div className={`absolute ${flip ? 'text-right' : ''}`} style={{ ...side, width: '46%', [high ? 'top' : 'bottom']: '10%' }}>
          <div className="ss-rise font-semibold uppercase text-white/70" style={{ ...delay(0.7), fontSize: u(0.95), letterSpacing: '0.34em' }}>
            <span className="mr-3 inline-block align-middle" style={{ width: u(2.6), height: 3, background: rgb(tint, 1.5) }} />
            {t.kind === 'movie' ? 'Movie' : 'Series'}
            {t.group ? ` · ${cleanName(t.group)}` : ''}
          </div>
          <div className="overflow-hidden" style={{ marginTop: v(1.6), paddingBottom: u(0.6) }}>
            <h2 className="ss-title line-clamp-3 font-[800]" style={{ ...delay(0.85), fontSize: titleSize(name), lineHeight: 1.02, letterSpacing: '-0.035em' }}>
              {name}
            </h2>
          </div>
          <div className="ss-rise font-medium text-white/85" style={{ ...delay(1.15), marginTop: v(1.4), fontSize: u(1.45) }}>
            {!!t.rating && (
              <span className="mr-5 inline-block rounded-full bg-white/10 px-4 py-1 ring-1 ring-white/20">
                <Star className="mr-2 inline-block fill-amber-300 align-[-0.1em] text-amber-300" style={{ width: u(1.2), height: u(1.2) }} />
                {t.rating.toFixed(1)}
              </span>
            )}
            {t.year}
          </div>
          {t.plot && (
            <p className="ss-rise line-clamp-3 text-white/70" style={{ ...delay(1.35), marginTop: v(2.4), fontSize: u(1.4), lineHeight: 1.55, maxWidth: u(40), marginLeft: flip ? 'auto' : 0 }}>
              {t.plot}
            </p>
          )}
          {/* how long until the next one */}
          <div className="ss-rise relative inline-block overflow-hidden rounded-full bg-white/15" style={{ ...delay(1.5), marginTop: v(3.2), width: u(12), height: 3 }}>
            <div className="ss-progress absolute inset-0" style={{ background: rgb(tint, 1.5), animationDuration: `${SLIDE_MS}ms` }} />
          </div>
        </div>
        <div className={`ss-rise absolute ${flip ? 'text-right' : ''}`} style={{ ...delay(1.2), ...side, [high ? 'bottom' : 'top']: '7%' }}>
          <div className="font-extralight leading-none tabular-nums text-white/80" style={{ fontSize: u(3.6) }}>{now}</div>
          <div className="mt-2 font-medium capitalize text-white/50" style={{ fontSize: u(1.05) }}>{day}</div>
        </div>
      </div>
    </div>
  )
}

/** One title at a time as a film poster come alive: full-height artwork slowly closing in, the title rising into place */
function Cinematic({ titles }: { titles: Title[] }) {
  const [slides, setSlides] = useState<(Art & { n: number })[]>([])
  const [none, setNone] = useState(false)
  const { t: now, d } = useClock()
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>, tidy: ReturnType<typeof setTimeout>
    let at = 0
    const next = async () => {
      for (let k = 0; k < titles.length && live; k++) {
        const art = await loadArt(titles[at++ % titles.length])
        if (art) return art
      }
      return null
    }
    const show = (art: Art | null, n: number) => {
      if (!live) return
      if (!art) return setNone(n === 0)
      setSlides((s) => [...s.slice(-1), { ...art, n }])
      tidy = setTimeout(() => setSlides((s) => s.slice(-1)), FADE_MS + 200)
      // fetched while this one is on screen
      const coming = next()
      timer = setTimeout(() => void coming.then((a) => show(a, n + 1)), SLIDE_MS)
    }
    void next().then((a) => show(a, 0))
    return () => {
      live = false
      clearTimeout(timer)
      clearTimeout(tidy)
    }
  }, [titles])
  if (none) return <ClockOnly />
  return (
    <>
      {slides.map((s, k) => (
        <Slide key={s.n} art={s} n={s.n} leaving={k < slides.length - 1} now={now} day={d} />
      ))}
    </>
  )
}

/** Tilted columns of posters gliding past each other, with the clock and one title from the wall in front */
function Wall({ titles }: { titles: Title[] }) {
  const { t: now, d } = useClock()
  const cols = 6
  const columns = useMemo(() => {
    const out: Title[][] = Array.from({ length: cols }, () => [])
    titles.forEach((t, k) => out[k % cols].push(t))
    // each half of a column must be taller than the tilted screen, also with a small library; two halves make the loop seamless
    return out.map((c, k) => {
      const own = c.length ? c : titles.slice(k % titles.length)
      const half = Array.from({ length: Math.ceil(8 / own.length) }, () => own).flat()
      return [...half, ...half]
    })
  }, [titles])
  // the clock and the title move on (nothing stays lit in one place for hours)
  const [spot, setSpot] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setSpot((s) => s + 1), 20_000)
    return () => clearInterval(id)
  }, [])
  const SPOTS = [
    { left: '6%', bottom: '9%' },
    { right: '6%', top: '9%' },
    { right: '6%', bottom: '9%' },
    { left: '6%', top: '9%' }
  ]
  const at = SPOTS[spot % SPOTS.length]
  const right = 'right' in at
  const feature = titles[spot % titles.length]
  return (
    <>
      <div className="ss-wall absolute inset-0">
        {/* (an inline transform: Tailwind's rotate and scale utilities use properties a 2021 TV can't parse. No clipping
            inside it, which is what would make a tilt expensive) */}
        <div className="absolute inset-0 flex px-2" style={{ transform: 'rotate(-7deg) scale(1.3)' }}>
          {columns.map((col, k) => (
            <div key={k} className="min-w-0 flex-1 px-2">
              <div className={k % 2 ? 'ss-down' : 'ss-up'} style={{ animationDuration: `${(col.length / 2) * (k % 3 === 1 ? 17 : k % 3 === 2 ? 14 : 12)}s` }}>
                {col.map((t, j) => (
                  // the space below belongs to each poster, so both halves are equally tall and the loop has no jump
                  <div key={`${t.id}:${j}`} className="pb-4">
                    <div className="relative overflow-hidden rounded-2xl bg-white/5" style={{ paddingBottom: '150%' }}>
                      <img src={artUrl(t.poster, 342)} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="ss-vignette absolute inset-0" />
      <div key={spot} className={`ss-spot absolute text-white ${right ? 'text-right' : ''}`} style={{ ...at, width: '44%' }}>
        <div className="ss-halo absolute" />
        <div className="relative">
          <div className="font-extralight leading-none tabular-nums" style={{ fontSize: u(9), letterSpacing: '-0.03em' }}>{now}</div>
          <div className="mt-2 font-medium capitalize text-white/70" style={{ fontSize: u(1.5) }}>{d}</div>
          <div className="font-semibold uppercase text-white/50" style={{ marginTop: v(3), fontSize: u(0.85), letterSpacing: '0.34em' }}>From your library</div>
          <div className="mt-2 truncate font-bold" style={{ fontSize: u(2.1) }}>{cleanName(feature.name)}</div>
          <div className="mt-1 text-white/60" style={{ fontSize: u(1.2) }}>
            {[feature.year, feature.rating ? `★ ${feature.rating.toFixed(1)}` : ''].filter(Boolean).join('  ·  ')}
          </div>
        </div>
      </div>
    </>
  )
}

/** Only a dim clock that glides slowly around: for the night, and what it turns into after hours */
function ClockOnly({ titles }: { titles?: Title[] }) {
  const { t: now, d } = useClock()
  const [step, setStep] = useState({ x: 0, y: 0, n: 0 })
  const [glow, setGlow] = useState<{ img: HTMLImageElement; n: number } | null>(null)
  useEffect(() => {
    const move = () => setStep((s) => ({ x: Math.random() * 44 - 22, y: Math.random() * 44 - 22, n: s.n + 1 }))
    const first = setTimeout(move, 100)
    const id = setInterval(move, 40_000)
    return () => (clearTimeout(first), clearInterval(id))
  }, [])
  // a faint breath of colour from one of the library's posters behind the digits, a new one every other minute
  const k = Math.floor(step.n / 3)
  useEffect(() => {
    if (!titles?.length) return setGlow(null)
    let live = true
    void load(artUrl(titles[k % titles.length].poster, 342)).then((img) => live && img && setGlow({ img, n: k }))
    return () => void (live = false)
  }, [titles, k])
  return (
    <>
      {glow && (
        <div key={glow.n} className="ss-spot absolute inset-0">
          <div className="absolute inset-0 opacity-25">
            <Soft img={glow.img} className="ss-ambient absolute inset-0 size-full" />
          </div>
          <div className="ss-vignette absolute inset-0" />
        </div>
      )}
      <div className="ss-glide absolute inset-0 flex flex-col items-center justify-center text-white/40" style={{ transform: `translate3d(${step.x}%, ${step.y}%, 0)` }}>
        <div className="font-thin leading-none tabular-nums" style={{ fontSize: u(10), letterSpacing: '-0.02em' }}>{now}</div>
        <div className="bg-white/20" style={{ width: u(4), height: 1, margin: `${v(2.4)} 0` }} />
        <div className="font-light capitalize text-white/30" style={{ fontSize: u(1.5), letterSpacing: '0.08em' }}>{d}</div>
      </div>
    </>
  )
}

/** Full-screen artwork slideshow. Any key press, click or real mouse movement ends it (and is not passed on). */
export function Screensaver({ onWake }: { onWake: () => void }) {
  const style = useApp((s) => s.settings.screensaverStyle) as Style | undefined
  const [titles] = useState(() => pick(48))
  const [age, setAge] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = root.current!
    const size = () => {
      el.style.setProperty('--u', `${el.clientWidth / 100}px`)
      el.style.setProperty('--v', `${el.clientHeight / 100}px`)
    }
    size()
    window.addEventListener('resize', size)
    return () => window.removeEventListener('resize', size)
  }, [])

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
    <div ref={root} data-ss className="fixed inset-0 z-[200] cursor-none overflow-hidden bg-black" role="presentation">
      {mode === 'cinematic' && <Cinematic titles={titles} />}
      {mode === 'wall' && <Wall titles={titles} />}
      {/* after hours: black and digits only */}
      {mode === 'clock' && <ClockOnly titles={age >= CLOCK_AFTER ? undefined : titles} />}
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
