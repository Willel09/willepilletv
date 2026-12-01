/**
 * Remembers the answer of an async lookup for a while (and shares one running call between simultaneous askers), so opening
 * the same title again, or its next episode, does not go back to the provider. A failure is not remembered.
 * shortcut: lives in memory only (gone at restart); persist it if opening a title right after a start should not need the provider.
 */
export function memoAsync<A extends unknown[], R>(fn: (...a: A) => Promise<R>, keyOf: (...a: A) => string, max = 80, ttlMs = 3_600_000, now = Date.now) {
  const m = new Map<string, { at: number; p: Promise<R> }>()
  return (...a: A): Promise<R> => {
    const k = keyOf(...a)
    const hit = m.get(k)
    if (hit && now() - hit.at < ttlMs) {
      m.delete(k) // newest last: the oldest entry is the first to go
      m.set(k, hit)
      return hit.p
    }
    const p = fn(...a)
    m.set(k, { at: now(), p })
    p.catch(() => m.get(k)?.p === p && m.delete(k))
    if (m.size > max) m.delete(m.keys().next().value!)
    return p
  }
}
