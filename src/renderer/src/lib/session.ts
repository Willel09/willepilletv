// Crash forensics. A TV that runs out of memory kills the app without a word: no error, no "page closed" event. So every run
// leaves a note that is kept up to date every few seconds and marked finished when the app closes or is put away normally.
// At the next start, a note that was never finished means the app was killed: it goes into the problem log with what it was
// doing (what played, in which player, how far in, how much memory), which is what's needed to find out why.
import { logProblem } from './problems'

const KEY = 'lumen:session'

interface Note {
  version: string
  start: number
  at: number
  /** closed normally, or put in the background (the TV may remove a background app: not a crash) */
  clean: boolean
  heapMB?: number
  playing?: string
  engine?: string
  playedS?: number
  tab?: string
  items?: number
}

/** What the player is doing right now, set by the Player screen */
export const playNote: { engine?: string; title?: string; at?: () => number } = {}

const heapMB = () => {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
  return m ? Math.round(m.usedJSHeapSize / 1048576) : undefined
}

export function describe(n: Note, now = Date.now()): string {
  const mins = Math.max(0, Math.round((n.at - n.start) / 60000))
  const doing = n.playing ? `playing “${n.playing}” in the ${n.engine === 'avplay' ? "TV's own player" : n.engine ? `built-in player (${n.engine})` : 'player'}${n.playedS ? ` after ${Math.floor(n.playedS / 60)}:${String(Math.floor(n.playedS % 60)).padStart(2, '0')}` : ''}` : `on the ${n.tab ?? 'home'} screen`
  const ago = Math.max(0, Math.round((now - n.at) / 60000))
  return `Lumen ${n.version} was closed unexpectedly (probably killed by the TV), ${ago} min ago after ${mins} min, while ${doing}${n.heapMB ? `. JavaScript memory ${n.heapMB} MB` : ''}${n.items ? `, ${n.items.toLocaleString()} titles loaded` : ''}.`
}

const read = (): Note | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    return null
  }
}

/** Call once at start. `state` says what the app shows now. */
export function startSessionNote(version: string, state: () => { tab?: string; items?: number }) {
  const prev = read()
  if (prev && !prev.clean) logProblem(describe(prev), 'crash')
  const note: Note = { version, start: Date.now(), at: Date.now(), clean: false }
  const save = () => {
    Object.assign(note, { at: Date.now(), heapMB: heapMB(), playing: playNote.title, engine: playNote.engine, playedS: playNote.at?.(), ...state() })
    try {
      localStorage.setItem(KEY, JSON.stringify(note))
    } catch {
      /* storage full: no forensics this time */
    }
  }
  const finish = (clean: boolean) => {
    note.clean = clean
    save()
  }
  save()
  const timer = setInterval(save, 5000)
  const hide = () => finish(true)
  const vis = () => (document.visibilityState === 'hidden' ? finish(true) : finish(false))
  window.addEventListener('pagehide', hide)
  document.addEventListener('visibilitychange', vis)
  return () => {
    finish(true) // the app part that started this note is gone (also: React's development double start must not look like a crash)
    clearInterval(timer)
    window.removeEventListener('pagehide', hide)
    document.removeEventListener('visibilitychange', vis)
  }
}
