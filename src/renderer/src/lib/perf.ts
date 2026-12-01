// What the app measures about itself on this device, to compare with the goals (Settings → Performance): how long the start took
// until Home had its rows, the library and the guide were in, and how long the last category change and search took.
// Kept on the device (the last launch's numbers), never sent anywhere.
const KEY = 'lumen:perf'
export type Metric = 'home' | 'library' | 'guide' | 'category' | 'search'
export interface Stat {
  last: number
  worst: number
  n: number
}
export type Perf = Partial<Record<Metric, Stat>> & { at?: number; titles?: number; programmes?: number }

let data: Perf = {}
const open = new Map<Metric, number>()
const listeners = new Set<() => void>()
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...data, at: Date.now() }))
  } catch {
    /* a convenience: losing one write is fine */
  }
  listeners.forEach((f) => f())
}

/** The numbers of the last launch (or what this one has so far) */
export const perfNow = (): Perf => data

/** What the previous launch measured: startup numbers are kept until this launch has its own */
export function perfLoad(): Perf {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Perf
  } catch {
    return {}
  }
}
export const perfListen = (f: () => void) => (listeners.add(f), () => void listeners.delete(f))

/** A launch begins with an empty slate; the last one stays readable with perfLoad until then */
export function perfReset() {
  data = {}
  open.clear()
}

export function perfSet(m: Metric, ms: number, extra?: Partial<Pick<Perf, 'titles' | 'programmes'>>) {
  const s = data[m]
  data = { ...data, ...extra, [m]: { last: ms, worst: Math.max(ms, s?.worst ?? 0), n: (s?.n ?? 0) + 1 } }
  save()
}
/** For things that start with a click and end when the screen has drawn the result */
export const perfStart = (m: Metric) => void open.set(m, performance.now())
export function perfEnd(m: Metric) {
  const t = open.get(m)
  if (t === undefined) return
  open.delete(m)
  perfSet(m, performance.now() - t)
}

export const GOALS: Record<Metric, { ms: number; label: string }> = {
  home: { ms: 1000, label: 'Start until Home shows its rows' },
  library: { ms: 1000, label: 'Start until the library is in' },
  guide: { ms: 3000, label: 'Start until the guide is in' },
  category: { ms: 100, label: 'Category change' },
  search: { ms: 100, label: 'Search' }
}
