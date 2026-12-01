// An inverted index for title search: every word of every title, sorted, with the titles it occurs in. A query word is
// looked up by prefix with a binary search, so finding the titles that match is proportional to the answer, not to the
// size of the library (500k titles: tens of milliseconds, where scanning them all took seconds).
// Typed arrays keep it small: about 4 bytes per word occurrence, instead of a string per title.

export interface SearchIndex {
  /** number of titles indexed */
  size: number
  /** every distinct word, sorted */
  tokens: string[]
  /** postings of token r are items[start[r] .. start[r + 1]) */
  start: Int32Array
  items: Int32Array
}

/** Collects (word, title) pairs a little at a time, then sorts them into an index with finish() */
export function createIndexBuilder(size: number) {
  const ids = new Map<string, number>()
  let word = new Int32Array(Math.max(1024, size * 4))
  let item = new Int32Array(word.length)
  let n = 0
  return {
    /** `key` is the title's normalised words, separated by single spaces */
    add(i: number, key: string) {
      let last = -1
      let from = 0
      for (let p = 0; p <= key.length; p++) {
        if (p < key.length && key.charCodeAt(p) !== 32) continue
        if (p > from) {
          const t = key.slice(from, p)
          let id = ids.get(t)
          if (id === undefined) ids.set(t, (id = ids.size))
          if (id !== last) {
            // (the same word twice in a row adds nothing; further repeats are removed in finish())
            if (n === word.length) {
              const w = new Int32Array(n * 2)
              const it = new Int32Array(n * 2)
              w.set(word)
              it.set(item)
              word = w
              item = it
            }
            word[n] = id
            item[n++] = i
            last = id
          }
        }
        from = p + 1
      }
    },
    /** Sorts everything into the index. The two passes over millions of entries are done in steps (`finishAsync` gives the screen a turn
        in between: in one go it was a pause of 0.5 s on a TV with 500k titles). */
    finish(): SearchIndex {
      const steps = finishSteps()
      let r = steps.next()
      while (!r.done) r = steps.next()
      return r.value
    },
    async finishAsync(turn: () => Promise<void>, budgetMs = 8): Promise<SearchIndex> {
      const steps = finishSteps()
      let r = steps.next()
      let last = performance.now()
      while (!r.done) {
        if (performance.now() - last > budgetMs) (await turn(), (last = performance.now()))
        r = steps.next()
      }
      return r.value
    }
  }

  function* finishSteps(): Generator<void, SearchIndex> {
    const STEP = 50_000
    const tokens = [...ids.keys()]
    const rankOf = new Int32Array(tokens.length) // id -> position in sorted order
    const order = tokens.map((_, i) => i).sort((a, b) => (tokens[a] < tokens[b] ? -1 : tokens[a] > tokens[b] ? 1 : 0))
    yield
    order.forEach((id, r) => (rankOf[id] = r))
    yield
    const start = new Int32Array(tokens.length + 1)
    for (let k = 0; k < n; k++) {
      start[rankOf[word[k]] + 1]++
      if (k % STEP === STEP - 1) yield
    }
    for (let r = 0; r < tokens.length; r++) start[r + 1] += start[r]
    const fill = start.slice(0, tokens.length)
    const items = new Int32Array(n)
    for (let k = 0; k < n; k++) {
      items[fill[rankOf[word[k]]]++] = item[k]
      if (k % STEP === STEP - 1) yield
    }
    return { size, tokens: order.map((id) => tokens[id]), start, items }
  }
}

/** First token >= t */
function lower(tokens: string[], t: string): number {
  let lo = 0
  let hi = tokens.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (tokens[mid] < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * The titles in which every query word is the start of some word (so "spid man" finds "Spider-Man"), at most `limit` of them.
 * Whole-word hits come first when there are more than `limit`.
 */
export function lookup(ix: SearchIndex, terms: string[], limit = 20_000): number[] {
  if (!terms.length) return []
  // each term's range of tokens that start with it, the narrowest first (it decides how much work the rest is)
  const ranges = terms
    .map((t) => {
      const lo = lower(ix.tokens, t)
      const hi = lower(ix.tokens, t + '￿')
      return { lo, hi, size: ix.start[hi] - ix.start[lo], exact: ix.tokens[lo] === t ? lo : -1 }
    })
    .sort((a, b) => a.size - b.size)
  if (ranges[0].size === 0) return []
  const stamp = new Uint8Array(ix.size) // how many terms an item has matched so far
  const out: number[] = []
  const pass = (k: number, r: number) => {
    for (let p = ix.start[r]; p < ix.start[r + 1] && out.length < limit; p++) {
      const it = ix.items[p]
      if (stamp[it] !== k) continue // missed an earlier term, or already counted for this one
      stamp[it] = k + 1
      if (k + 1 === ranges.length) out.push(it)
    }
  }
  ranges.forEach((g, k) => {
    // the exact word first: with a cap, its titles are the ones that survive
    const rs = g.exact >= 0 ? [g.exact, ...Array.from({ length: g.hi - g.lo }, (_, j) => g.lo + j).filter((r) => r !== g.exact)] : Array.from({ length: g.hi - g.lo }, (_, j) => g.lo + j)
    for (const r of rs) pass(k, r)
  })
  return out
}

/**
 * Like `lookup`, but a query word may match any word for which `matcher(term)(word)` holds (a part of a word, a typo). Those are
 * found by going through the *vocabulary* (a few hundred thousand distinct words for 500k titles), never through the titles:
 * a query that matches nothing used to scan 500k titles for seconds.
 */
export function lookupBy(ix: SearchIndex, terms: string[], matcher: (term: string) => (word: string) => boolean, limit = 20_000): number[] {
  if (!terms.length) return []
  const groups = terms
    .map((t) => {
      const ok = matcher(t)
      const ranks: number[] = []
      let size = 0
      for (let r = 0; r < ix.tokens.length; r++)
        if (ok(ix.tokens[r])) {
          ranks.push(r)
          size += ix.start[r + 1] - ix.start[r]
        }
      // the exact word first: with a cap, its titles are the ones that survive
      const at = ranks.findIndex((r) => ix.tokens[r] === t)
      if (at > 0) ranks.unshift(...ranks.splice(at, 1))
      return { ranks, size }
    })
    .sort((a, b) => a.size - b.size)
  if (groups[0].size === 0) return []
  const stamp = new Uint8Array(ix.size)
  const out: number[] = []
  groups.forEach((g, k) => {
    for (const r of g.ranks)
      for (let p = ix.start[r]; p < ix.start[r + 1] && out.length < limit; p++) {
        const it = ix.items[p]
        if (stamp[it] !== k) continue
        stamp[it] = k + 1
        if (k + 1 === groups.length) out.push(it)
      }
  })
  return out
}
