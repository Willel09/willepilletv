import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle, Captions, Maximize2, X, ChevronDown, ChevronLeft, ChevronUp, Copy, ExternalLink, Gauge, Heart, Languages, Maximize, Minimize,
  Cast, Moon, Pause, Pin, PictureInPicture2, Play, RotateCcw, RotateCw, Signal, SkipForward, Volume1, Volume2, VolumeX
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Spinner } from '../components/ui'
import { nowNext, useNow } from '../lib/epg'
import { artUrl, cleanName, clock, duration } from '../lib/format'
import { inIntro, introOf, recordSkip } from '../lib/intro'
import { capHeight, heightLabel, heightOf, siblingsOf } from '../lib/quality'
import { playNote } from '../lib/session'
import { addWatch } from '../lib/stats'
import { sheetSpring, spring } from '../lib/motion'
import type { CastDevice } from '../../../shared/types'
import { api, canMiniPlayer, closePlayer, setCastTo, expandPlayer, index, isFavorite, minimizePlayer, playChannel, playEpisode, playPreviousChannel, saveProgress, toast, toggleFavorite, useApp, type PlayRequest } from '../store'

const desktop = api.device === 'desktop'
const tv = api.device === 'tv'
import { explainProbe } from '../../../shared/core/probe'
import { createEngine, pickEngines, type Engine, type Track } from './engine'

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n))
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]
const SLEEP = [0, 15, 30, 60, 90]

function CtrlBtn({ label, onClick, children, active, big }: { label: string; onClick: () => void; children: ReactNode; active?: boolean; big?: boolean }) {
  return (
    <motion.button
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.92 }}
      transition={spring}
      aria-label={label}
      title={label}
      onClick={onClick}
      data-nav-default={big ? '' : undefined}
      className={`grid shrink-0 place-items-center rounded-full transition-colors ${big ? 'size-13 bg-white text-black hover:bg-white/90' : 'size-10 text-white/85 hover:bg-white/14 hover:text-white'} ${active ? 'bg-white/18 text-white' : ''}`}
    >
      {children}
    </motion.button>
  )
}

function Menu<T extends string | number>({ title, options, value, onPick, footer }: { title: string; options: { value: T; label: string }[]; value: T; onPick: (v: T) => void; footer?: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.95 }}
      transition={spring}
      className="glass-strong absolute bottom-full right-0 mb-16 w-60 origin-bottom-right rounded-[22px] p-2"
    >
      <div className="px-3 pb-1.5 pt-2 text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">{title}</div>
      <div className="max-h-72 overflow-y-auto">
        {options.map((o) => (
          <button key={String(o.value)} onClick={() => onPick(o.value)} className={`flex w-full items-center justify-between rounded-[14px] px-3 py-2 text-left text-[13.5px] font-medium hover:bg-white/10 ${o.value === value ? 'text-white' : 'text-white/70'}`}>
            <span className="truncate">{o.label}</span>
            {o.value === value && <span className="size-2 rounded-full bg-accent shadow-[0_0_10px_var(--accent)]" />}
          </button>
        ))}
      </div>
      {footer && <div className="px-3 pb-2 pt-1 text-[11.5px] leading-snug text-white/45">{footer}</div>}
    </motion.div>
  )
}

function SeekBar({ time, dur, buffered, onSeek }: { time: number; dur: number; buffered: number; onSeek: (t: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const ratio = (x: number) => {
    const r = ref.current!.getBoundingClientRect()
    return clamp((x - r.left) / r.width)
  }
  const pos = drag ?? (dur ? time / dur : 0)
  return (
    <div
      ref={ref}
      className="group relative flex h-6 cursor-pointer items-center"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag(ratio(e.clientX))
      }}
      onPointerMove={(e) => {
        const r = ratio(e.clientX)
        setHover(r)
        if (drag !== null) setDrag(r)
      }}
      onPointerUp={() => {
        if (drag !== null) onSeek(drag * dur)
        setDrag(null)
      }}
      onPointerLeave={() => setHover(null)}
    >
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/20 transition-[height] duration-200 group-hover:h-2">
        <div className="absolute inset-y-0 left-0 rounded-full bg-white/30" style={{ width: `${clamp(dur ? buffered / dur : 0) * 100}%` }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${pos * 100}%` }} />
      </div>
      <div className="absolute size-4 -translate-x-1/2 scale-0 rounded-full bg-white shadow-[0_2px_10px_rgb(0_0_0/0.5)] transition-transform group-hover:scale-100" style={{ left: `${pos * 100}%` }} />
      {hover !== null && (
        <div className="glass-strong pointer-events-none absolute -top-10 -translate-x-1/2 rounded-xl px-2.5 py-1 text-[12px] font-semibold tabular-nums" style={{ left: `${hover * 100}%` }}>
          {duration(hover * dur)}
        </div>
      )}
    </div>
  )
}

interface SessionProps {
  req: PlayRequest
  mini: boolean
  fullscreen: boolean
  sleepAt: number
  setSleepAt: (t: number) => void
}

/** One playback session. Re-keyed on every channel zap / episode so all state resets cleanly. */
function Session({ req, mini, fullscreen, sleepAt, setSleepAt }: SessionProps) {
  const settings = useApp((s) => s.settings)
  const epg = useApp((s) => s.epg)
  useApp((s) => s.favorites)
  const t = useNow(15_000)
  const live = req.kind === 'live'
  const video = useRef<HTMLVideoElement>(null)
  const engine = useRef<Engine | null>(null)

  const [altFormat, setAltFormat] = useState(false)
  const [engineIdx, setEngineIdx] = useState(0)
  const [nonce, setNonce] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const firstError = useRef<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(true)
  const [time, setTime] = useState(0)
  const [dur, setDur] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [volume, setVolume] = useState(() => {
    const v = Number(localStorage.getItem('volume') ?? 1)
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1
  })
  const [muted, setMuted] = useState(false)
  const [res, setRes] = useState('')
  const [rate, setRate] = useState(1)
  const [menu, setMenu] = useState<'audio' | 'subs' | 'speed' | 'sleep' | 'cast' | 'quality' | null>(null)
  const castTo = useApp((s) => s.castTo)
  const casting = useRef(false)
  casting.current = !!castTo
  const [castDevices, setCastDevices] = useState<CastDevice[] | null>(null)
  const [tracks, setTracks] = useState<{ audio: Track[]; subs: Track[]; ca: number; cs: number }>({ audio: [], subs: [], ca: -1, cs: -1 })
  const [visible, setVisible] = useState(true)
  const [numBuf, setNumBuf] = useState('')
  const [upNext, setUpNext] = useState<number | null>(null)
  // last 30 s of an episode (the "next episode" card) and the learned intro stretch: set only when they change, so the
  // 4-times-a-second time updates don't re-render the player while its controls are hidden
  const [soon, setSoon] = useState(false)
  const [level, setLevel] = useState(-1)
  const [soonOff, setSoonOff] = useState(false)
  const [introOn, setIntroOn] = useState(false)
  const intro = useMemo(() => (req.kind === 'episode' && req.show ? introOf(req.show.id) : null), [req])
  const [onTop, setOnTop] = useState(false)
  const profile = useApp((s) => s.activeProfile)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // Xtream live channels can be switched between MPEG-TS and HLS
  const fmt = req.channel?.xt ? (altFormat ? (settings.liveFormat === 'ts' ? 'm3u8' : 'ts') : settings.liveFormat) : null
  const url = fmt ? req.url.replace(/\.(ts|m3u8)$/, `.${fmt}`) : req.url
  // Dolby/DTS sound: the converter (Windows, see main/transcode.ts) streams the film with stereo AAC sound, starting
  // `at` seconds in; the <video>'s own clock then starts at 0, so `at` is added to every time shown or saved
  const [tc, setTc] = useState<{ base: string; dur: number; hevc: boolean; src: string; at: number } | null>(null)
  const off = tc?.at ?? 0
  // a downloaded copy plays from this PC; `url` stays what casting, VLC and the history use
  const playUrl = tc ? `${tc.base}/stream.mp4?src=${encodeURIComponent(tc.src)}&ss=${tc.at}${tc.hevc ? '&hevc=1' : ''}` : req.local ?? url
  // A 2021 TV's MSE (what the built-in engines use) plays at most FHD, so a 4K/8K channel can only play in the TV's own player:
  // trying the others after it fails would just stutter or take the app down
  const uhdLive = tv && live && heightOf(req.title) >= 2160
  const engines = useMemo(() => {
    const e = pickEngines(playUrl, live, tv && settings.tvPlayer !== 'builtin')
    return uhdLive ? e.filter((k) => k === 'avplay') : e
  }, [playUrl, live, settings.tvPlayer, uhdLive])

  // casting: hand the stream to the TV (again after zapping) and keep the local video paused
  useEffect(() => {
    if (!castTo || !api.cast) return
    video.current?.pause()
    const at = video.current?.currentTime || req.startAt
    api.cast
      .start(castTo.id, { url: req.channel?.xt ? req.url.replace(/\.(ts|m3u8)$/, '.ts') : url, hlsUrl: req.channel?.xt ? req.url.replace(/\.(ts|m3u8)$/, '.m3u8') : undefined, title: cleanName(req.title), poster: artUrl(req.poster ?? req.channel?.logo, 780), live, startAt: at })
      .then((r) => {
        if (r.ok) return toast(`Playing on ${castTo.name}`)
        toast(r.error!)
        setCastTo(null)
      })
  }, [castTo?.id, url]) // eslint-disable-line react-hooks/exhaustive-deps
  const openCast = () => {
    setMenu(menu === 'cast' ? null : 'cast')
    setCastDevices(null)
    api.cast!.discover().then(setCastDevices)
  }
  const stopCast = () => {
    void api.cast?.stop()
    setCastTo(null)
    video.current?.play().catch(() => {})
  }

  const nextEp = useMemo(() => {
    if (!req.episodes || !req.episode) return undefined
    const i = req.episodes.findIndex((e) => e.id === req.episode!.id)
    return i >= 0 ? req.episodes[i + 1] : undefined
  }, [req])

  /* ---------- engine lifecycle ---------- */
  // where the next engine should start: the resume point, or where playback was when an engine had to be replaced
  const seekTo = useRef<number | null>(null)
  const toastResume = useRef(false)
  const reconnects = useRef(0)
  useEffect(() => {
    seekTo.current = req.startAt ?? null
    toastResume.current = !!req.startAt
    reconnects.current = 0
    pos.current = { t: 0, d: 0 } // not the previous title's position
    setTc(null)
  }, [req])

  /** Switch to the converted stream at the current position */
  const convert = useCallback(
    async (auto = false) => {
      if (!api.transcode || live) return
      const src = req.local ? `dl:${req.local.split('/').pop()}` : url
      const i = await api.transcode.info(src)
      if (!i?.duration) return auto ? undefined : toast("Couldn't convert the sound of this file.")
      if (auto && !i.audio.some((a) => /^(ac3|eac3|dts|truehd|mlp)$/i.test(a))) return
      const at = Math.max(0, pos.current.t || seekTo.current || 0)
      seekTo.current = null // the converted stream starts there
      toastResume.current = false
      setTc({ base: i.base, dur: i.duration, hevc: i.video === 'hevc', src, at })
      if (!auto) toast('Converting the sound to stereo')
    },
    [req, url, live]
  )
  // films whose container header names Dolby/DTS sound (a quick look at the first bytes) are converted straight away
  useEffect(() => {
    if (live || !api.transcode) return
    if (req.local) return void convert(true)
    void api.probe?.(url).then((r) => {
      if (r.codecs.some((c) => /Dolby|DTS/.test(c))) void convert(true)
    })
  }, [req]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (tc) setDur(tc.dur)
  }, [tc])

  /** Seek: within what is loaded, or (converted films) restart the stream there */
  const jump = (x: number) => {
    const el = video.current!
    if (tc) {
      const rel = x - tc.at
      const b = el.buffered
      let inside = false
      for (let i = 0; i < b.length; i++) if (rel >= b.start(i) - 0.05 && rel <= b.end(i)) inside = true
      if (!inside) return void setTc({ ...tc, at: Math.max(0, x) })
      el.currentTime = rel
    } else el.currentTime = x
  }

  useEffect(() => {
    const v = video.current!
    let done = false
    let started = false
    setError(null)
    setBuffering(true)
    const fail = (msg: string) => {
      if (done) return
      done = true
      const at = pos.current.t
      // it was playing: a network hiccup, not a format this engine can't play. Reconnect the same engine where
      // it was (a few times), instead of switching to another one and starting the film over
      if (started && reconnects.current < 3) {
        reconnects.current++
        if (!live && at > 0) seekTo.current = at
        return setNonce((n) => n + 1)
      }
      firstError.current ??= msg
      if (!started && engineIdx < engines.length - 1) {
        if (!live && at > 0) seekTo.current = at
        return setEngineIdx((i) => i + 1)
      }
      setError(firstError.current)
      if (req.local) return setError("This downloaded file can't be played. Delete it under Downloads and download it again.")
      // every way to play it failed: find out why (provider refusal, connection limit, codec) and say so
      api.probe?.(url).then((r) => {
        const why = explainProbe(r, api.device)
        if (why && video.current) setError(why)
      })
    }
    const onPlaying = () => (started = true)
    v.addEventListener('playing', onPlaying)
    const stall = setTimeout(() => !started && fail("The stream isn't responding. The channel may be offline."), 25_000)
    const syncTracks = () => {
      const e = engine.current
      if (e) setTracks({ audio: e.audio(), subs: e.subs(), ca: e.currentAudio(), cs: e.currentSub() })
    }
    if (!engines[engineIdx]) {
      clearTimeout(stall)
      setError(uhdLive ? "This channel is 4K or 8K, which a TV only plays in Samsung's own player, and that isn't available here. Install the latest Lumen.wgt, or pick the HD version of the channel." : 'No way to play this stream.')
      return () => v.removeEventListener('playing', onPlaying)
    }
    engine.current = createEngine(engines[engineIdx], v, playUrl, live, fail, syncTracks, capHeight(settings.maxResolution), settings.userAgent)
    return () => {
      done = true
      clearTimeout(stall)
      v.removeEventListener('playing', onPlaying)
      engine.current?.destroy()
      engine.current = null
    }
  }, [playUrl, engineIdx, nonce, engines, live]) // eslint-disable-line react-hooks/exhaustive-deps

  // Samsung's player draws behind the page: while it is the engine, everything over the picture must be see-through
  const avActive = engines[engineIdx] === 'avplay'
  useEffect(() => {
    if (!avActive) return
    document.documentElement.classList.add('avplay')
    return () => document.documentElement.classList.remove('avplay')
  }, [avActive])

  // what is playing, for the crash note (lib/session.ts)
  useEffect(() => {
    playNote.engine = engines[engineIdx]
    playNote.title = cleanName(req.title)
    playNote.at = () => pos.current.t
    return () => {
      playNote.engine = playNote.title = playNote.at = undefined
    }
  }, [engines, engineIdx, req])

  const retry = () => {
    firstError.current = null
    setEngineIdx(0)
    setNonce((n) => n + 1)
  }

  /* ---------- progress / history ---------- */
  // Tracked in a ref: by the time unmount cleanups run, the engine has already unloaded the <video>
  const pos = useRef({ t: 0, d: 0 })
  const save = useCallback((now = false) => {
    const { t, d } = pos.current
    if (live || !isFinite(d) || d < 60 || t < 1) return
    saveProgress({ id: req.id, kind: req.kind, name: req.title, subtitle: req.subtitle, poster: req.poster, url: req.url, position: t, duration: d, updatedAt: Date.now(), parentId: req.show?.id }, now)
  }, [req, live])

  useEffect(() => {
    const id = setInterval(() => !video.current?.paused && save(), 15_000)
    return () => {
      clearInterval(id)
      save(true)
    }
  }, [save])

  // "Your Stats": time actually spent playing (not paused, not casting), in 10 s steps
  const title = !live && (req.kind === 'episode' ? req.show : req.kind === 'movie' ? { id: req.id, name: req.title } : undefined)
  useEffect(() => {
    if (!playing || castTo || api.device === 'tv') return // TVs keep no stats: a storage write every 10 s is not worth it there
    const id = setInterval(() => addWatch(profile, 10, title ? { id: title.id, name: cleanName(title.name) } : undefined), 10_000)
    return () => clearInterval(id)
  }, [playing, castTo, profile, title && title.id]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- video events ---------- */
  const onMeta = () => {
    const v = video.current!
    v.volume = volume
    v.playbackRate = rate
    setRes(v.videoHeight ? (v.videoHeight >= 2000 ? '4K' : `${v.videoHeight >= 1000 ? 1080 : v.videoHeight >= 700 ? 720 : v.videoHeight}p`) : '')
    if (seekTo.current) {
      jump(seekTo.current)
      if (toastResume.current) toast(`Resumed from ${duration(seekTo.current)}`)
      seekTo.current = null
      toastResume.current = false
    }
  }
  const onFirstPlay = () => {
    if (live && req.channel)
      saveProgress({ id: req.id, kind: 'live', name: req.title, poster: req.channel.logo, url: req.url, position: 0, duration: 0, updatedAt: Date.now() })
  }
  const onEnded = () => {
    const v = video.current!
    if (live) return setError('The stream ended.')
    saveProgress({ id: req.id, kind: req.kind, name: req.title, subtitle: req.subtitle, poster: req.poster, url: req.url, position: tc?.dur ?? v.duration, duration: tc?.dur ?? v.duration, updatedAt: Date.now(), parentId: req.show?.id }, true)
    if (nextEp && settings.autoplayNext) setUpNext(8)
    else closePlayer()
  }

  useEffect(() => {
    if (upNext === null) return
    if (upNext <= 0) return void playEpisode(req.show!, nextEp!, req.episodes!, true)
    const id = setTimeout(() => setUpNext((n) => (n ?? 1) - 1), 1000)
    return () => clearTimeout(id)
  }, [upNext, req, nextEp])

  /* ---------- controls ---------- */
  const show = useCallback(() => {
    setVisible(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      // TVs: controls hide only when no button is in use; a menu or the error card keeps them up
      const a = document.activeElement as HTMLElement | null
      if (tv && a?.tagName === 'BUTTON' && a.closest('[data-player]')) return show()
      setVisible(false)
    }, 3200)
  }, [])
  useEffect(() => (show(), () => clearTimeout(hideTimer.current)), [show])

  const v = () => video.current!
  const toggle = () => (v().paused ? v().play().catch(() => {}) : v().pause())
  // a jump forward by the user early in an episode (several quick presses count as one) teaches Skip Intro
  const skipped = useRef<{ from: number; to: number; timer?: ReturnType<typeof setTimeout> } | null>(null)
  const userJump = (x: number) => {
    const from = v().currentTime + off
    jump(x)
    if (req.kind !== 'episode' || !req.show || x <= from) return
    const s = skipped.current
    if (s?.timer) clearTimeout(s.timer)
    const cur = s ?? { from, to: x }
    cur.to = x
    const showId = req.show.id
    cur.timer = setTimeout(() => ((skipped.current = null), recordSkip(showId, cur.from, cur.to)), 4000)
    skipped.current = cur
  }
  const seek = (d: number) => !live && userJump(clamp(v().currentTime + off + d, 0, tc?.dur ?? (v().duration || 0)))
  const toggleOnTop = () => {
    setOnTop(!onTop)
    api.win.setAlwaysOnTop?.(!onTop)
  }
  useEffect(() => () => void api.win.setAlwaysOnTop?.(false), [])
  const setVol = (x: number) => {
    const n = clamp(x)
    v().volume = n
    v().muted = false
    setVolume(n)
    localStorage.setItem('volume', String(n))
  }
  const zap = (d: number) => {
    const list = req.channels ?? index().channels
    if (!req.channel || !list.length) return
    const i = list.findIndex((c) => c.id === req.channel!.id)
    playChannel(list[(i + d + list.length) % list.length], list)
  }
  const pip = () => (document.pictureInPictureElement ? document.exitPictureInPicture() : v().requestPictureInPicture()).catch(() => toast('Picture in Picture is not available for this stream'))
  const vlc = async () => {
    const r = await api.openInVlc(url, req.title)
    if (!r.ok) toast(r.error!)
    else v().pause()
  }
  const copy = () => navigator.clipboard.writeText(url).then(() => toast('Stream URL copied'))
  const toggleSubs = () => {
    if (!tracks.subs.length) return toast('No subtitles in this stream')
    engine.current?.setSub(tracks.cs >= 0 ? -1 : 0)
  }
  // Esc/Back: leave fullscreen first, then shrink to the mini player (TV: close)
  const close = () => (fullscreen ? api.win.setFullscreen(false) : canMiniPlayer ? minimizePlayer() : closePlayer())

  // Channel number entry ("1", "0", "4" → channel 104)
  useEffect(() => {
    if (!numBuf) return
    const id = setTimeout(() => {
      const n = +numBuf
      setNumBuf('')
      const list = req.channels ?? index().channels
      const ch = list.find((c) => c.num === n) ?? list[n - 1]
      if (ch) playChannel(ch, list)
      else toast(`No channel ${n}`)
    }, 1300)
    return () => clearTimeout(id)
  }, [numBuf, req.channels])

  // the handler sees this render's state through a ref; the listener itself is added once, not on every
  // render (the player re-renders several times a second while playing)
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  onKeyRef.current = (e: KeyboardEvent) => {
    if (mini || useApp.getState().sourceSheet) return
    show()
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (tv) {
      // The remote: with a player button in focus (controls, a menu, the error card) the arrows move between
      // buttons and Back steps out of them; with none, the arrows seek / zap and OK brings up the controls
      const a = document.activeElement as HTMLElement | null
      const onButton = a?.tagName === 'BUTTON' && !!a.closest('[data-player]')
      if (onButton && k.startsWith('Arrow')) return // spatial navigation takes it
      if (onButton && (k === 'Escape' || k === 'Backspace') && !menu && !error) {
        a!.blur()
        setVisible(false)
        e.preventDefault()
        return void e.stopImmediatePropagation()
      }
      if (!onButton && (k === 'Enter' || (!live && (k === 'ArrowDown' || k === 'ArrowUp')))) {
        document.querySelector<HTMLElement>('[data-player] [data-nav-default]')?.focus()
        e.preventDefault()
        return void e.stopImmediatePropagation()
      }
    }
    switch (k) {
      case ' ':
      case 'k':
      case 'MediaPlayPause': toggle(); break
      case 'MediaPlay': v().play().catch(() => {}); break
      case 'MediaPause': v().pause(); break
      case 'MediaStop': closePlayer(); break
      case 'MediaRewind': seek(-10); break
      case 'MediaFastForward': seek(10); break
      case 'ChannelUp': zap(1); break
      case 'ChannelDown': zap(-1); break
      case 'ColorF0Red': if (req.channel) toggleFavorite(req.channel); break
      case 'ColorF1Green': toggleSubs(); break
      case 'ColorF2Yellow':
      case 'l': if (req.channel) playPreviousChannel(); break
      case 'Escape':
      case 'Backspace': if (menu) setMenu(null); else close(); break
      case 'ArrowLeft': seek(-10); break
      case 'ArrowRight': seek(10); break
      case 'ArrowUp': live ? zap(1) : setVol(volume + 0.05); break
      case 'ArrowDown': live ? zap(-1) : setVol(volume - 0.05); break
      case 'PageUp': zap(1); break
      case 'PageDown': zap(-1); break
      case 'f': api.win.setFullscreen(!fullscreen); break
      case 'm': v().muted = !v().muted; break
      case 'p': pip(); break
      case 't': if (api.win.setAlwaysOnTop) toggleOnTop(); break
      case 'c': toggleSubs(); break
      case 'n': if (nextEp) playEpisode(req.show!, nextEp, req.episodes!, true); break
      default:
        if (live && /^[0-9]$/.test(k)) setNumBuf((b) => (b + k).slice(-4))
        else return // let Enter/Tab etc. work normally
    }
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onKeyRef.current(e)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Sleep timer
  useEffect(() => {
    if (!sleepAt) return
    const id = setInterval(() => {
      if (Date.now() < sleepAt) return
      setSleepAt(0)
      video.current?.pause()
      api.win.setFullscreen(false)
      closePlayer()
      toast('Sleep timer: playback stopped. Good night!')
    }, 5000)
    return () => clearInterval(id)
  }, [sleepAt, setSleepAt])

  // Windows' media overlay and the keyboard's media keys: Now Playing with artwork, play/pause, ±10 s, next/previous
  const ctl = useRef({ seek, zap })
  ctl.current = { seek, zap }
  useEffect(() => {
    const ms = typeof navigator !== 'undefined' && api.device !== 'tv' ? navigator.mediaSession : undefined // TVs have their own remote handling
    if (!ms || mini) return
    const art = req.poster ?? req.channel?.logo
    ms.metadata = new MediaMetadata({ title: cleanName(req.title), artist: req.subtitle ?? (live ? 'Live' : ''), artwork: art ? [{ src: artUrl(art, 342) ?? "" }] : [] })
    const on = (a: MediaSessionAction, f: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, f)
      } catch {
        /* an older browser without that action */
      }
    }
    on('play', () => void video.current?.play())
    on('pause', () => video.current?.pause())
    on('seekbackward', () => ctl.current.seek(-10))
    on('seekforward', () => ctl.current.seek(10))
    on('previoustrack', live ? () => ctl.current.zap(-1) : null)
    on('nexttrack', live ? () => ctl.current.zap(1) : nextEp ? () => playEpisode(req.show!, nextEp, req.episodes!, true) : null)
    return () => {
      for (const a of ['play', 'pause', 'seekbackward', 'seekforward', 'previoustrack', 'nexttrack'] as const) on(a, null)
      ms.metadata = null
    }
  }, [req, mini, live, nextEp])

  // Quality menu: the levels of an adaptive stream, and (live) the provider's other versions of the channel, e.g. FHD next to 8K
  const levels = engine.current?.levels?.() ?? []
  const others = useMemo(() => (menu === 'quality' && req.channel ? siblingsOf(req.channel, index().channels) : []), [menu, req.channel]) // eslint-disable-line react-hooks/exhaustive-deps
  const cap = capHeight(settings.maxResolution)
  const hasQuality = levels.length > 1 || !!(live && req.channel)
  const qualities: { value: string; label: string }[] =
    hasQuality
      ? [
          ...(levels.length > 1 ? [{ value: 'auto', label: cap ? `Auto (up to ${heightLabel(cap)})` : 'Auto' }, ...[...levels].sort((a, b) => b.height - a.height).map((l) => ({ value: `l:${l.id}`, label: heightLabel(l.height) }))] : []),
          ...others.sort((a, b) => b.height - a.height).map((o) => ({ value: `c:${o.channel.id}`, label: `${cleanName(o.channel.name)}${o.height ? ` · ${heightLabel(o.height)}` : ''}` }))
        ]
      : []

  const shown = !mini && (visible || !playing || !!menu || !!error)
  // Time and buffer only matter while something on screen shows them: otherwise skip the re-render (4x a second)
  const watching = shown || mini
  const watchRef = useRef(watching)
  watchRef.current = watching
  useEffect(() => {
    const el = video.current
    if (!watching || !el) return
    setTime(el.currentTime + off)
    if (el.buffered.length) setBuffered(el.buffered.end(el.buffered.length - 1) + off)
  }, [watching]) // eslint-disable-line react-hooks/exhaustive-deps
  const { now, next, progress } = live ? nowNext(epg?.programmes[req.id], t) : {}
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  const fav = req.channel && isFavorite(req.channel.id)

  return (
    <div className="absolute inset-0" style={{ cursor: shown || mini ? 'default' : 'none' }} onMouseMove={show} onClick={() => setMenu(null)}>
      <video
        ref={video}
        className="absolute inset-0 size-full bg-black object-contain"
        playsInline
        onClick={toggle}
        onDoubleClick={() => api.win.setFullscreen(!fullscreen)}
        onPlay={(e) => (casting.current ? e.currentTarget.pause() : setPlaying(true))}
        onPause={() => (setPlaying(false), save(true))}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => (setBuffering(false), setError(null))}
        onCanPlay={() => setBuffering(false)}
        onLoadedMetadata={onMeta}
        onLoadedData={onFirstPlay}
        onTimeUpdate={(e) => {
          const el = e.currentTarget
          if (el.currentSrc || el.srcObject) pos.current = { t: el.currentTime + off, d: tc?.dur ?? el.duration }
          const t = el.currentTime + off
          if (watchRef.current) setTime(t)
          const d = tc?.dur ?? el.duration
          const s = !live && !!nextEp && isFinite(d) && d - t <= 30 && d - t > 0
          if (s !== soon) setSoon(s)
          const i = inIntro(intro, t)
          if (i !== introOn) setIntroOn(i)
        }}
        onDurationChange={(e) => setDur(tc ? tc.dur : isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onProgress={(e) => {
          const b = e.currentTarget.buffered
          if (b.length && watchRef.current) setBuffered(b.end(b.length - 1) + off)
        }}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        onRateChange={(e) => setRate(e.currentTarget.playbackRate)}
        onEnded={onEnded}
      />

      {/* casting */}
      {castTo && !mini && (
        <div className="absolute inset-0 grid place-items-center bg-black/80">
          <div className="glass-strong flex flex-col items-center gap-4 rounded-[28px] px-10 py-8 text-center">
            <Cast className="size-10 text-white" />
            <div>
              <div className="text-[13px] font-semibold uppercase tracking-[0.14em] text-white/55">Playing on</div>
              <div className="mt-1 text-[22px] font-bold text-white">{castTo.name}</div>
            </div>
            <button onClick={stopCast} className="rounded-full bg-white px-6 py-2.5 text-[14px] font-semibold text-black hover:bg-white/90">Stop casting</button>
          </div>
        </div>
      )}

      {/* buffering */}
      <AnimatePresence>
        {buffering && !error && !castTo && (
          <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="glass-strong flex flex-col items-center gap-3 rounded-[28px] px-8 py-6">
              <Spinner className="size-8 text-white" />
              <span className="text-[13px] font-medium text-white/70">{engineIdx > 0 ? 'Trying another way to play…' : live ? 'Tuning in…' : 'Loading…'}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* top bar */}
      <motion.div animate={{ opacity: shown ? 1 : 0, y: shown ? 0 : -20 }} transition={spring} className={`${mini ? '' : 'drag'} absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-black/70 to-transparent px-4 pb-16 pt-5 sm:px-8 sm:pt-7 ${shown ? '' : 'pointer-events-none'}`}>
        <div className="no-drag flex min-w-0 items-center gap-4">
          <CtrlBtn label={canMiniPlayer ? 'Mini player (Esc)' : 'Back'} onClick={canMiniPlayer ? minimizePlayer : closePlayer}><ChevronLeft className="size-6" /></CtrlBtn>
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              {live && req.channel?.num !== undefined && <span className="text-[15px] font-semibold tabular-nums text-white/50">{req.channel.num}</span>}
              <h2 className="truncate text-[22px] font-bold tracking-[-0.025em] text-white">{cleanName(req.title)}</h2>
            </div>
            {(req.subtitle || now) && <p className="truncate text-[14px] text-white/65">{req.subtitle ?? now?.title}</p>}
          </div>
        </div>
        <div className="no-drag flex shrink-0 items-center gap-2">
          {live && <span className="hidden items-center gap-1.5 rounded-full bg-red-500/90 sm:flex px-3 py-1 text-[11.5px] font-bold uppercase tracking-[0.1em] text-white"><span className="size-1.5 animate-pulse rounded-full bg-white" />Live</span>}
          {res && <span className="glass-thin hidden rounded-full px-3 py-1 sm:inline text-[11.5px] font-bold text-white/85">{res}</span>}
          {req.channel && (
            <CtrlBtn label={fav ? 'Remove from Favorites' : 'Add to Favorites'} onClick={() => toggleFavorite(req.channel!)}>
              <Heart className={`size-5 ${fav ? 'fill-rose-400 text-rose-400' : ''}`} />
            </CtrlBtn>
          )}
          {api.win.setAlwaysOnTop && !mini && (
            <CtrlBtn label={onTop ? 'Stop keeping on top (T)' : 'Keep on top (T)'} onClick={toggleOnTop} active={onTop}>
              <Pin className={`size-5 ${onTop ? 'fill-current' : ''}`} />
            </CtrlBtn>
          )}
          {canMiniPlayer && <CtrlBtn label="Close" onClick={closePlayer}><X className="size-5" /></CtrlBtn>}
        </div>
      </motion.div>

      {/* number entry */}
      <AnimatePresence>
        {numBuf && (
          <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="glass-strong absolute right-10 top-28 rounded-[24px] px-7 py-4 text-[44px] font-bold tabular-nums tracking-[-0.03em] text-white">
            {numBuf}
          </motion.div>
        )}
      </AnimatePresence>

      {/* bottom controls */}
      <motion.div
        animate={{ opacity: shown ? 1 : 0, y: shown ? 0 : 40 }}
        transition={spring}
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent pb-8 pt-24 ${shown ? '' : 'pointer-events-none'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="glass-strong mx-auto w-[94%] max-w-[1120px] rounded-[30px] px-3 pb-3 pt-3 sm:px-6 sm:pb-4 sm:pt-4">
          {live ? (
            <div className="flex items-center gap-4 px-1 text-[12.5px] tabular-nums text-white/60">
              {now ? (
                <>
                  <span>{clock(now.start)}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20"><div className="h-full rounded-full bg-white" style={{ width: `${(progress ?? 0) * 100}%` }} /></div>
                  <span>{clock(now.stop)}</span>
                  {next && <span className="hidden max-w-64 truncate text-white/45 md:inline">Next: {next.title}</span>}
                </>
              ) : (
                <div className="h-1.5 flex-1 rounded-full bg-gradient-to-r from-red-500/80 to-red-500/30" />
              )}
            </div>
          ) : (
            <div className="flex items-center gap-4 text-[12.5px] font-medium tabular-nums text-white/65">
              <span className="w-14 text-right">{duration(time)}</span>
              <div className="flex-1"><SeekBar time={time} dur={dur} buffered={buffered} onSeek={userJump} /></div>
              <span className="w-14">-{duration(Math.max(0, dur - time))}</span>
            </div>
          )}

          <div className="mt-2.5 flex items-center gap-1.5">
            {live ? (
              <>
                <CtrlBtn label="Previous channel (↓)" onClick={() => zap(-1)}><ChevronDown className="size-5.5" /></CtrlBtn>
                <CtrlBtn big label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? <Pause className="size-6 fill-black" /> : <Play className="ml-0.5 size-6 fill-black" />}</CtrlBtn>
                <CtrlBtn label="Next channel (↑)" onClick={() => zap(1)}><ChevronUp className="size-5.5" /></CtrlBtn>
              </>
            ) : (
              <>
                <CtrlBtn label="Back 10 seconds" onClick={() => seek(-10)}><RotateCcw className="size-5" /></CtrlBtn>
                <CtrlBtn big label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? <Pause className="size-6 fill-black" /> : <Play className="ml-0.5 size-6 fill-black" />}</CtrlBtn>
                <CtrlBtn label="Forward 10 seconds" onClick={() => seek(10)}><RotateCw className="size-5" /></CtrlBtn>
                {nextEp && <CtrlBtn label="Next episode (N)" onClick={() => playEpisode(req.show!, nextEp, req.episodes!, true)}><SkipForward className="size-5" /></CtrlBtn>}
              </>
            )}

            {/* TVs have their own volume: the slider would only trap the remote's arrows */}
            <div className={`group/vol ml-3 hidden items-center gap-1 ${tv ? '' : 'sm:flex'}`}>
              <CtrlBtn label="Mute (M)" onClick={() => (v().muted = !v().muted)}><VolIcon className="size-5" /></CtrlBtn>
              <input data-nav-ignore type="range" min={0} max={1} step={0.01} value={muted ? 0 : volume} onChange={(e) => setVol(+e.target.value)} aria-label="Volume" className="w-24 cursor-pointer" />
            </div>

            <div className="flex-1" />

            <div className="relative hidden sm:block" onClick={(e) => e.stopPropagation()}>
              <CtrlBtn label="Audio" active={menu === 'audio'} onClick={() => setMenu(menu === 'audio' ? null : 'audio')}><Languages className="size-5" /></CtrlBtn>
              <AnimatePresence>
                {menu === 'audio' && (
                  <Menu
                    title="Audio"
                    value={tracks.ca}
                    options={tracks.audio.length ? tracks.audio.map((a) => ({ value: a.id, label: a.label })) : [{ value: -1, label: 'Default' }]}
                    onPick={(id) => (engine.current?.setAudio(id), setTracks((x) => ({ ...x, ca: id })), setMenu(null))}
                    footer={
                      desktop && api.transcode && !live ? (
                        tc ? 'Dolby/DTS sound is being converted to stereo.' : <button className="font-semibold text-white/80 underline" onClick={() => (setMenu(null), void convert())}>No sound? Convert Dolby/DTS sound</button>
                      ) : desktop ? "No sound? AC3/DTS audio isn't supported by the built-in player — open the stream in VLC." : undefined
                    }
                  />
                )}
              </AnimatePresence>
            </div>
            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <CtrlBtn label="Subtitles (C)" active={menu === 'subs' || tracks.cs >= 0} onClick={() => setMenu(menu === 'subs' ? null : 'subs')}><Captions className="size-5" /></CtrlBtn>
              <AnimatePresence>
                {menu === 'subs' && (
                  <Menu title="Subtitles" value={tracks.cs} options={[{ value: -1, label: 'Off' }, ...tracks.subs.map((s) => ({ value: s.id, label: s.label }))]} onPick={(id) => (engine.current?.setSub(id), setMenu(null))} footer={!tracks.subs.length ? 'This stream has no subtitles.' : undefined} />
                )}
              </AnimatePresence>
            </div>
            {hasQuality && (
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <CtrlBtn label="Quality" active={menu === 'quality' || level >= 0} onClick={() => setMenu(menu === 'quality' ? null : 'quality')}><Signal className="size-5" /></CtrlBtn>
                <AnimatePresence>
                  {menu === 'quality' && (
                    <Menu
                      title="Quality"
                      value={level >= 0 ? `l:${level}` : 'auto'}
                      options={qualities.length ? qualities : [{ value: 'auto', label: 'Only one quality in this stream' }]}
                      onPick={(v) => {
                        setMenu(null)
                        if (v.startsWith('c:')) return void playChannel(index().channels.find((c) => c.id === v.slice(2))!, req.channels)
                        const id = v === 'auto' ? -1 : +v.slice(2)
                        engine.current?.setLevel?.(id)
                        setLevel(id)
                      }}
                    />
                  )}
                </AnimatePresence>
              </div>
            )}
            {!live && (
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <CtrlBtn label="Playback speed" active={menu === 'speed' || rate !== 1} onClick={() => setMenu(menu === 'speed' ? null : 'speed')}><Gauge className="size-5" /></CtrlBtn>
                <AnimatePresence>
                  {menu === 'speed' && <Menu title="Speed" value={rate} options={SPEEDS.map((s) => ({ value: s, label: s === 1 ? 'Normal' : `${s}×` }))} onPick={(s) => ((v().playbackRate = s), setMenu(null))} />}
                </AnimatePresence>
              </div>
            )}
            <div className="relative hidden sm:block" onClick={(e) => e.stopPropagation()}>
              <CtrlBtn label="Sleep timer" active={menu === 'sleep' || !!sleepAt} onClick={() => setMenu(menu === 'sleep' ? null : 'sleep')}><Moon className="size-5" /></CtrlBtn>
              <AnimatePresence>
                {menu === 'sleep' && (
                  <Menu
                    title="Sleep Timer"
                    value={sleepAt ? -1 : 0}
                    options={SLEEP.map((m) => ({ value: m, label: m ? `${m} minutes` : 'Off' }))}
                    onPick={(m) => (setSleepAt(m ? Date.now() + m * 60_000 : 0), setMenu(null), m && toast(`Playback will stop in ${m} minutes`))}
                    footer={sleepAt ? `Stopping at ${clock(sleepAt)}` : undefined}
                  />
                )}
              </AnimatePresence>
            </div>
            {api.cast && (
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <CtrlBtn label="Cast to TV" active={menu === 'cast' || !!castTo} onClick={openCast}><Cast className="size-5" /></CtrlBtn>
                <AnimatePresence>
                  {menu === 'cast' && (
                    <Menu
                      title="Cast to"
                      value={castTo?.id ?? ''}
                      options={[
                        ...(castDevices ?? []).map((d) => ({ value: d.id, label: `${d.name}${d.kind === 'dlna' ? ' · DLNA' : ''}` })),
                        ...(castTo ? [{ value: '__stop', label: 'Stop casting' }] : [])
                      ]}
                      onPick={(id) => (setMenu(null), id === '__stop' ? stopCast() : setCastTo({ id, name: castDevices!.find((d) => d.id === id)!.name }))}
                      footer={castDevices === null ? 'Searching your network…' : !castDevices.length ? 'No TVs found. Chromecast / Google TV and Samsung TVs must be on and on the same network as this PC.' : undefined}
                    />
                  )}
                </AnimatePresence>
              </div>
            )}
            {!tv && <div className="hidden sm:block"><CtrlBtn label="Picture in Picture (P)" onClick={pip}><PictureInPicture2 className="size-5" /></CtrlBtn></div>}
            {desktop && <CtrlBtn label="Open in VLC" onClick={vlc}><ExternalLink className="size-5" /></CtrlBtn>}
            {!tv && <CtrlBtn label="Fullscreen (F)" onClick={() => api.win.setFullscreen(!fullscreen)}>{fullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}</CtrlBtn>}
          </div>
        </div>
      </motion.div>

      {/* mini player overlay: click to expand */}
      {mini && (
        <div className="group absolute inset-0 cursor-pointer" onClick={expandPlayer}>
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/40 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
          <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
            <div className="min-w-0 pt-1 text-white">
              <div className="truncate text-[13px] font-semibold">{cleanName(req.title)}</div>
              {(req.subtitle || now) && <div className="truncate text-[11.5px] text-white/65">{req.subtitle ?? now?.title}</div>}
            </div>
            <div className="flex shrink-0 gap-1.5" onClick={(e) => e.stopPropagation()}>
              <button aria-label="Expand" onClick={expandPlayer} className="glass-thin grid size-8 place-items-center rounded-full text-white hover:bg-white/20"><Maximize2 className="size-4" /></button>
              <button aria-label="Close" onClick={closePlayer} className="glass-thin grid size-8 place-items-center rounded-full text-white hover:bg-white/20"><X className="size-4" /></button>
            </div>
          </div>
          <button
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={(e) => (e.stopPropagation(), toggle())}
            className="absolute left-1/2 top-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-black opacity-0 shadow-xl transition-opacity duration-300 group-hover:opacity-100"
          >
            {playing ? <Pause className="size-5 fill-black" /> : <Play className="ml-0.5 size-5 fill-black" />}
          </button>
          {live ? (
            <span className="absolute bottom-3 left-3 flex items-center gap-1 rounded-full bg-red-500/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-white"><span className="size-1 rounded-full bg-white" />Live</span>
          ) : (
            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20"><div className="h-full bg-white" style={{ width: `${dur ? (time / dur) * 100 : 0}%` }} /></div>
          )}
          {error && !castTo && <div className="absolute inset-0 grid place-items-center bg-black/70 p-4 text-center text-[12.5px] font-medium text-white">Can't play this {live ? 'channel' : 'video'}. Click to see why.</div>}
        </div>
      )}

      {/* skip intro: learned from where you skipped before in this series */}
      <AnimatePresence>
        {!mini && introOn && intro && (
          <motion.button
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 30 }}
            transition={sheetSpring}
            onClick={(e) => (e.stopPropagation(), jump(intro.to))}
            className="glass-strong absolute bottom-40 right-10 rounded-full px-6 py-3 text-[14px] font-semibold text-white"
          >
            Skip Intro
          </motion.button>
        )}
      </AnimatePresence>

      {/* up next */}
      <AnimatePresence>
        {!mini && nextEp && (upNext !== null || (soon && !soonOff && settings.autoplayNext)) && (
          <motion.div initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={sheetSpring} className="glass-strong absolute bottom-40 right-10 w-80 rounded-[26px] p-5" onClick={(e) => e.stopPropagation()}>
            <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/50">{upNext !== null ? `Up Next in ${upNext}` : 'Next episode'}</div>
            <div className="mt-1 truncate text-[16px] font-semibold text-white">S{nextEp.season} E{nextEp.episode} · {nextEp.title}</div>
            <div className="mt-4 flex gap-2">
              <button onClick={() => setUpNext(0)} className="flex-1 rounded-full bg-white py-2 text-[13px] font-semibold text-black">Play Now</button>
              {upNext !== null ? (
                <button onClick={() => (setUpNext(null), closePlayer())} className="glass-thin flex-1 rounded-full py-2 text-[13px] font-semibold text-white">Close</button>
              ) : (
                <button onClick={() => setSoonOff(true)} className="glass-thin flex-1 rounded-full py-2 text-[13px] font-semibold text-white">Not now</button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* error */}
      <AnimatePresence>
        {error && !mini && !castTo && menu !== 'cast' && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 grid place-items-center bg-black/55 backdrop-blur-md" onClick={(e) => e.stopPropagation()}>
            <motion.div initial={{ y: 30, scale: 0.95 }} animate={{ y: 0, scale: 1 }} transition={sheetSpring} className="glass-strong w-[500px] max-w-[92vw] rounded-[32px] p-8 text-center">
              <div className="mx-auto mb-5 grid size-16 place-items-center rounded-full bg-amber-400/15 text-amber-300"><AlertTriangle className="size-8" /></div>
              <h3 className="text-[22px] font-bold tracking-[-0.025em] text-white">Can't play this {live ? 'channel' : 'video'}</h3>
              <p className="mx-auto mt-3 max-w-sm text-[14px] leading-relaxed text-white/65">{error}</p>
              <div className="mt-7 flex flex-wrap justify-center gap-2.5">
                <button autoFocus onClick={retry} className="flex h-10 items-center gap-2 rounded-full bg-white px-5 text-[13.5px] font-semibold text-black"><RotateCw className="size-4" /> Retry</button>
                {req.channel?.xt && (
                  <button onClick={() => (setAltFormat((a) => !a), (firstError.current = null), setEngineIdx(0))} className="glass-thin flex h-10 items-center rounded-full px-5 text-[13.5px] font-semibold text-white">
                    Try {fmt === 'ts' ? 'HLS' : 'MPEG-TS'}
                  </button>
                )}
                {api.cast && <button onClick={openCast} className="glass-thin flex h-10 items-center gap-2 rounded-full px-5 text-[13.5px] font-semibold text-white"><Cast className="size-4" /> Cast to TV</button>}
                {desktop && <button onClick={vlc} className="glass-thin flex h-10 items-center gap-2 rounded-full px-5 text-[13.5px] font-semibold text-white"><ExternalLink className="size-4" /> Open in VLC</button>}
                {!tv && <button onClick={copy} className="glass-thin flex h-10 items-center gap-2 rounded-full px-5 text-[13.5px] font-semibold text-white"><Copy className="size-4" /> Copy URL</button>}
              </div>
              {live && <button onClick={() => zap(1)} className="mt-4 text-[13px] font-semibold text-white/55 hover:text-white">Next channel →</button>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** `req` is passed as a prop (not read from the store) so the exit animation keeps the last frame */
export default function Player({ req }: { req: PlayRequest }) {
  const [fullscreen, setFullscreen] = useState(false)
  const [sleepAt, setSleepAt] = useState(0)
  const mini = useApp((s) => s.playerMini)
  // where the mini player was dragged to (relative to its corner); kept for the next time it shrinks
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const dragged = useRef(false)
  // the visible area (visualViewport) — on phones innerWidth can include off-screen layout width
  const viewport = () => ({ w: visualViewport?.width ?? innerWidth, h: visualViewport?.height ?? innerHeight })
  const [vp, setVp] = useState(viewport)
  useEffect(() => {
    const onResize = () => setVp(viewport())
    addEventListener('resize', onResize)
    visualViewport?.addEventListener('resize', onResize)
    return () => (removeEventListener('resize', onResize), visualViewport?.removeEventListener('resize', onResize))
  }, [])
  useEffect(() => api.onWindowState((s) => setFullscreen(s.fullscreen)), [])
  useEffect(
    () => () => {
      api.win.setFullscreen(false)
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {})
    },
    []
  )
  useEffect(() => {
    if (mini) api.win.setFullscreen(false)
  }, [mini])

  // Position and size are animated as plain properties (no layout transforms), and the drag offset
  // is part of the same target, so shrinking, dragging and expanding never fight each other.
  const margin = vp.w < 520 ? 12 : 24
  const mw = Math.min(420, vp.w - margin * 2)
  const mh = Math.round((mw * 9) / 16)
  const left = vp.w - mw - margin
  const top = vp.h - mh - margin
  const box = mini
    ? { top, left, width: mw, height: mh, borderRadius: 22, ...offset }
    // percentages, not innerWidth: phone browsers can report a layout viewport wider than the screen
    : { top: 0, left: 0, width: '100%', height: '100%', borderRadius: 0, x: 0, y: 0 }

  const startDrag = (e: React.PointerEvent) => {
    if (!mini || e.button !== 0) return
    const start = { px: e.clientX, py: e.clientY, ...offset }
    let moved = false
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.px
      const dy = ev.clientY - start.py
      if (!moved && Math.hypot(dx, dy) < 6) return
      moved = true
      setDragging(true)
      // keep the whole mini player on screen
      setOffset({ x: Math.min(12, Math.max(12 - left, start.x + dx)), y: Math.min(12, Math.max(12 - top, start.y + dy)) })
    }
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      setDragging(false)
      if (moved) (dragged.current = true), setTimeout(() => (dragged.current = false), 50)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }

  return (
    <motion.div
      data-theme="dark"
      data-nav-scope={mini ? undefined : ''}
      data-player
      onPointerDown={startDrag}
      // a drag that ends over the player must not count as "click to expand"
      onClickCapture={(e) => dragged.current && e.stopPropagation()}
      className={`force-dark no-drag fixed z-50 overflow-hidden bg-black text-fg ${mini ? `shadow-[0_30px_80px_-10px_rgb(0_0_0/0.8)] ring-1 ring-white/15 ${dragging ? 'cursor-grabbing' : ''}` : ''}`}
      // no `filter` here: framer leaves `blur(0px)` behind, and a filter above the <video> sends every frame through an extra GPU pass
      initial={{ opacity: 0, scale: 1.06, ...box }}
      animate={{ opacity: 1, scale: 1, ...box }}
      exit={{ opacity: 0, scale: mini ? 0.9 : 1.03 }}
      transition={dragging ? { duration: 0 } : sheetSpring}
    >
      <Session key={req.id} req={req} mini={mini} fullscreen={fullscreen} sleepAt={sleepAt} setSleepAt={setSleepAt} />
    </motion.div>
  )
}
