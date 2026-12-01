// The Home rows from the last time they were built, kept on the device so the next start shows them at once
// while the (up to 500k titles) library is still being read: stale-while-revalidate. Replaced as soon as Home has rebuilt them.

type Title = { id: string; kind: string; plot?: string; episodes?: unknown[] }
export interface HomeRows<T extends Title = Title> {
  featured: T[]
  forYou: T[]
  newMovies: T[]
  newSeries: T[]
  topRated: T[]
  last?: T
  similar: T[]
  signals: T[]
  fresh: T[]
}

function readLocal<T>(k: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null
  } catch {
    return null
  }
}
function writeLocal(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* storage full: the cache is a convenience, the next start just shows a spinner a little longer */
  }
}

const key = (profile: string) => `lumen:home:${profile}`
// the shape of the saved rows: leave it alone unless it changes, a new number makes the first start after an update cold again
const VERSION = 1
// a cache shows old rows: past this age it is cheaper to show a spinner than a week-old "Newest Movies"
const MAX_AGE = 14 * 86400_000

// the long plot and inline episode lists would only make the cache big; a series that has episodes inline (M3U) is left out
const slim = <T extends Title>(t: T): T | null => (t.episodes?.length ? null : t.plot ? { ...t, plot: undefined } : t)
const slimAll = <T extends Title>(l: T[]) => l.map(slim).filter((x): x is T => !!x)

export function saveHome<T extends Title>(profile: string, rows: HomeRows<T>, now = Date.now()) {
  const out: HomeRows<T> = {
    featured: slimAll(rows.featured),
    forYou: slimAll(rows.forYou),
    newMovies: slimAll(rows.newMovies),
    newSeries: slimAll(rows.newSeries),
    topRated: slimAll(rows.topRated),
    last: rows.last && (slim(rows.last) ?? undefined),
    similar: slimAll(rows.similar),
    signals: slimAll(rows.signals),
    fresh: slimAll(rows.fresh)
  }
  writeLocal(key(profile), { v: VERSION, at: now, rows: out })
}

export function loadHome<T extends Title>(profile: string, now = Date.now()): HomeRows<T> | null {
  const c = readLocal<{ v?: number; at?: number; rows?: HomeRows<T> }>(key(profile))
  if (!c || c.v !== VERSION || !c.rows || typeof c.at !== 'number' || now - c.at > MAX_AGE) return null
  const r = c.rows
  const lists = [r.featured, r.forYou, r.newMovies, r.newSeries, r.topRated, r.similar, r.signals, r.fresh]
  return lists.every(Array.isArray) ? r : null
}

export const clearHome = (profile: string) => writeLocal(key(profile), null)
