// Samsung's own player (AVPlay) for TVs. It decodes in hardware (4K, HEVC), buffers by itself in memory the TV sets aside for
// it, and plays what Samsung supports: MKV, MPEG-TS, DTS/AC3 sound... The browser's <video> instead buffered a whole 4K
// file in the app's own memory and the TV killed the app after a couple of minutes.
//
// AVPlay draws on a video plane BEHIND the page, not into the <video> element. So this engine makes the (empty) <video>
// element behave like a playing one: its time, length, state and events come from AVPlay. The player screen stays as it is.
// The page must be see-through over the picture: the Player sets the `avplay` class on <html> (see index.css).
import type { Engine, Track } from './engine'

interface Info {
  index: number
  type: string
  extra_info: string
}
interface Avplay {
  open(url: string): void
  close(): void
  stop(): void
  play(): void
  pause(): void
  prepareAsync(ok: () => void, fail: (e: unknown) => void): void
  seekTo(ms: number, ok?: () => void, fail?: (e: unknown) => void): void
  getDuration(): number
  setListener(l: Record<string, (...args: never[]) => void>): void
  setDisplayRect(x: number, y: number, w: number, h: number): void
  setDisplayMethod(m: string): void
  setStreamingProperty(key: string, value: string): void
  setBufferingParam(option: string, unit: string, seconds: number): void
  getTotalTrackInfo(): Info[]
  getCurrentStreamInfo(): Info[]
  setSelectTrack(type: string, index: number): void
  setSilentSubtitle(on: boolean): void
  setSpeed(n: number): void
}

const api = () => (window as unknown as { webapis?: { avplay?: Avplay } }).webapis?.avplay

/** Is Samsung's player available (the TV runtime loaded webapis.js)? */
export const avplayReady = () => typeof api()?.open === 'function'

/**
 * webapis.js lives in the TV runtime, under $WEBAPIS. The TV package's index.html loads it; for an app that was installed
 * before that, it is loaded here. Resolves whether the player is there, after at most 3 seconds.
 */
export function loadWebapis(): Promise<boolean> {
  if (avplayReady()) return Promise.resolve(true)
  return new Promise((resolve) => {
    const s = document.createElement('script')
    const done = () => resolve(avplayReady())
    s.src = '$WEBAPIS/webapis/webapis.js'
    s.onload = done
    s.onerror = done
    setTimeout(done, 3000)
    document.head.appendChild(s)
  })
}

const json = (s: string): Record<string, string> => {
  try {
    return JSON.parse(s)
  } catch {
    return {}
  }
}

/** "eng · 5.1" for an audio track, from AVPlay's extra_info */
export function trackLabel(t: Info, n: number): string {
  const x = json(t.extra_info)
  const lang = (x.language || x.track_lang || '').replace(/\0/g, '').trim()
  const ch = +x.channels
  const layout = ch === 6 ? '5.1' : ch === 8 ? '7.1' : ch === 2 ? 'stereo' : ''
  return [lang && lang !== 'und' ? lang.toUpperCase() : `Track ${n + 1}`, layout].filter(Boolean).join(' · ')
}

const OWN = ['currentTime', 'duration', 'paused', 'ended', 'readyState', 'currentSrc', 'volume', 'muted', 'playbackRate', 'buffered', 'videoHeight', 'videoWidth', 'play', 'pause'] as const

/** Max resolution (Settings) for adaptive streams: the picture size AVPlay may not go above */
const LIMIT: Record<number, string> = { 1080: '1920X1080', 720: '1280X720', 480: '854X480' }

export function createAvplay(video: HTMLVideoElement, url: string, live: boolean, onFatal: (msg: string) => void, onTracks: () => void, ua: string, maxHeight = 0): Engine {
  const av = api()!
  const surface = document.createElement('object')
  surface.type = 'application/avplayer'
  surface.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none'
  document.body.appendChild(surface)

  let ms = 0
  let duration = 0
  let paused = true
  let height = 0
  let rate = 1
  let closed = false
  let failed = false
  let cur = -1 // the subtitle track chosen (-1 = off)
  const fire = (name: string) => video.dispatchEvent(new Event(name))
  const fail = (msg: string) => {
    if (failed || closed) return
    failed = true
    onFatal(msg)
  }
  const tracks = () => {
    try {
      return av.getTotalTrackInfo()
    } catch {
      return []
    }
  }
  const selected = (type: string) => {
    try {
      return av.getCurrentStreamInfo().find((t) => t.type === type)?.index ?? -1
    } catch {
      return -1
    }
  }

  const start = () => {
    paused = false
    try {
      av.play()
    } catch (e) {
      return fail(`The TV's player could not start (${(e as Error).message ?? e}).`)
    }
    fire('play')
    fire('playing')
  }

  const props: PropertyDescriptorMap = {
    currentTime: {
      get: () => ms / 1000,
      set: (s: number) => {
        ms = Math.max(0, s * 1000)
        fire('seeking')
        const done = () => fire('seeked')
        try {
          av.seekTo(Math.round(ms), done, done)
        } catch {
          done()
        }
        fire('timeupdate')
      }
    },
    duration: { get: () => duration },
    paused: { get: () => paused },
    ended: { get: () => false },
    readyState: { get: () => 4 },
    currentSrc: { get: () => url },
    // volume and mute belong to the TV (its remote); the player's own slider does nothing here
    volume: { get: () => 1, set: () => {} },
    muted: { get: () => false, set: () => {} },
    playbackRate: {
      get: () => rate,
      set: (r: number) => {
        // AVPlay speeds are whole numbers
        if (Number.isInteger(r) && r >= 1) {
          rate = r
          try {
            av.setSpeed(r)
          } catch {
            /* not in this state */
          }
          fire('ratechange')
        }
      }
    },
    buffered: { get: () => ({ length: 0, start: () => 0, end: () => 0 }) },
    videoHeight: { get: () => height },
    videoWidth: { get: () => 0 },
    play: {
      value: () => {
        if (!paused) return Promise.resolve()
        start()
        return Promise.resolve()
      }
    },
    pause: {
      value: () => {
        if (paused) return
        paused = true
        try {
          av.pause()
        } catch {
          /* not playing */
        }
        fire('pause')
      }
    }
  }
  for (const k of Object.keys(props)) props[k].configurable = true
  Object.defineProperties(video, props)

  // a failure to even start is reported after this call has returned, so the player has the engine in hand
  const later = (msg: string) => void setTimeout(() => fail(msg), 0)
  try {
    av.open(url)
    // these listeners may only be set before prepare (AVPlay's IDLE state)
    av.setListener({
      onbufferingstart: () => fire('waiting'),
      onbufferingcomplete: () => (fire('canplay'), !paused && fire('playing')),
      oncurrentplaytime: ((t: number) => ((ms = t), fire('timeupdate'))) as never,
      onstreamcompleted: () => {
        try {
          av.stop() // otherwise the last picture stays on the screen
        } catch {
          /* already stopped */
        }
        paused = true
        fire('ended')
      },
      onerror: ((e: unknown) => fail(`The TV's player stopped (${e}).`)) as never
    })
    try {
      av.setStreamingProperty('USER_AGENT', ua)
    } catch {
      /* the provider sees the TV's own agent */
    }
    if (LIMIT[maxHeight])
      try {
        av.setStreamingProperty('ADAPTIVE_INFO', `FIXED_MAX_RESOLUTION=${LIMIT[maxHeight]}`)
      } catch {
        /* not an adaptive stream */
      }
    // a few seconds ahead is plenty: the point is not to fill memory
    for (const option of ['PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_FOR_RESUME'])
      try {
        av.setBufferingParam(option, 'PLAYER_BUFFER_SIZE_IN_SECOND', 10)
      } catch {
        /* default buffering */
      }
    av.setDisplayRect(0, 0, 1920, 1080) // AVPlay's screen is always 1920 x 1080
    try {
      av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX')
    } catch {
      /* full screen */
    }
    av.prepareAsync(
      () => {
        if (closed) return
        duration = live ? Infinity : av.getDuration() / 1000
        try {
          height = +json(av.getCurrentStreamInfo().find((t) => t.type === 'VIDEO')?.extra_info ?? '{}').Height || 0
        } catch {
          /* unknown */
        }
        try {
          av.setSilentSubtitle(true) // subtitles only when chosen
        } catch {
          /* none */
        }
        fire('durationchange')
        fire('loadedmetadata') // the player resumes here (it seeks)
        fire('loadeddata')
        onTracks()
        start()
      },
      (e) => fail(`The TV's player could not open this stream (${e}).`)
    )
  } catch (e) {
    later(`The TV's player could not open this stream (${(e as Error).message ?? e}).`)
  }

  const label = (t: Info, i: number): Track => ({ id: t.index, label: trackLabel(t, i) })
  return {
    kind: 'avplay',
    destroy: () => {
      closed = true
      for (const f of [() => av.stop(), () => av.close()])
        try {
          f()
        } catch {
          /* already closed */
        }
      surface.remove()
      for (const k of OWN) delete (video as unknown as Record<string, unknown>)[k]
    },
    audio: () => tracks().filter((t) => t.type === 'AUDIO').map(label),
    subs: () => tracks().filter((t) => t.type === 'TEXT').map(label),
    currentAudio: () => selected('AUDIO'),
    currentSub: () => cur,
    setAudio: (id) => {
      try {
        av.setSelectTrack('AUDIO', id)
      } catch {
        /* cannot switch now */
      }
      onTracks()
    },
    setSub: (id) => {
      try {
        if (id < 0) av.setSilentSubtitle(true)
        else (av.setSelectTrack('TEXT', id), av.setSilentSubtitle(false))
        cur = id
      } catch {
        /* none */
      }
      onTracks()
    }
  }
}
