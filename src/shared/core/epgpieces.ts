// The TV guide cut into pieces for storage and transfer. A guide can hold a million programmes (tens of thousands of channels,
// a few dozen each): as one value it is over IndexedDB's ~128 MB limit (and one 150 MB JSON.parse freezes the window),
// and cut by number of channels the pieces are still far too big. So: pieces of at most `max` programmes.
// Channels that share a guide (HD/SD/backup copies of one channel) share one list in memory; here they stay one entry,
// so they are stored, sent and read once instead of once per channel.
import type { Epg, Programme } from '../types'

/** the channel ids that share one list of programmes */
export type EpgGroup = [string[], Programme[]]

export const EPG_PIECE = 20_000

/** Channels that point at the very same list become one group. */
export function groupEpg(programmes: Record<string, Programme[]>): EpgGroup[] {
  const by = new Map<Programme[], string[]>()
  for (const id of Object.keys(programmes)) {
    const list = programmes[id]
    const ids = by.get(list)
    if (ids) ids.push(id)
    else by.set(list, [id])
  }
  return [...by].map(([list, ids]) => [ids, list])
}

/** Pieces of at most `max` programmes (one group bigger than that is a piece of its own); an empty guide has no pieces. */
export function splitGroups(groups: EpgGroup[], max = EPG_PIECE): EpgGroup[][] {
  const out: EpgGroup[][] = []
  let cur: EpgGroup[] = []
  let n = 0
  for (const g of groups) {
    if (cur.length && n + g[1].length > max) (out.push(cur), (cur = []), (n = 0))
    cur.push(g)
    n += g[1].length
  }
  if (cur.length) out.push(cur)
  return out
}

/** Back to one record per channel (channels of a group get the same array again). */
export function joinGroups(pieces: Iterable<EpgGroup[]>, into: Record<string, Programme[]> = {}): Record<string, Programme[]> {
  for (const piece of pieces) for (const [ids, list] of piece) for (const id of ids) into[id] = list
  return into
}

/** One stored piece of any version: groups (now), [channel, list] pairs (1.7.1 and older) */
export function groupsOfStored(piece: unknown[]): EpgGroup[] {
  return piece.map((e) => {
    const [a, list] = e as [string | string[], Programme[]]
    return [Array.isArray(a) ? a : [a], list]
  })
}
export type StoredEpg = Omit<Epg, 'programmes'> & { programmes?: Record<string, Programme[]> | [string, Programme[]][] }
