import type { Programme } from '../../../shared/types'

/** Read back from IndexedDB or over IPC, every programme has its own copy of "News" or "Weather" (1M programmes ≈ 60 MB).
    Share them again, in slices after the guide is already in use. Lists shared by several channels are visited once. */
export function shareTitles(lists: Programme[][], slice = 400, delay = 30) {
  const pool = new Map<string, string>()
  const seen = new Set<Programme[]>()
  let i = 0
  const step = () => {
    for (const end = Math.min(i + slice, lists.length); i < end; i++) {
      if (seen.has(lists[i])) continue
      seen.add(lists[i])
      for (const p of lists[i]) {
        const t = pool.get(p.title)
        if (t === undefined) pool.set(p.title, p.title)
        else p.title = t
      }
    }
    if (i < lists.length) setTimeout(step, delay)
  }
  setTimeout(step, 2500)
}
