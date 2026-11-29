import type { MovieVersion } from '../../../shared/types'

export type Quality = 'auto' | '4k' | '1080p' | '720p'
const HEIGHT = { '4k': 2160, '1080p': 1080, '720p': 720 } as const

/** Picture height a version's or channel's name promises ("SE-4K", "BBC One 8K", "EN · 1080P"), 0 if it says nothing */
export const heightOf = (label: string) => (/\b8k\b|4320/i.test(label) ? 4320 : /4k|2160|uhd/i.test(label) ? 2160 : /1080|fhd/i.test(label) ? 1080 : /720|\bhd\b/i.test(label) ? 720 : /576|480|\bsd\b/i.test(label) ? 480 : 0)

/**
 * Which copy to start on: the best one that is not above the wished quality, otherwise the lowest above it.
 * Copies without a stated quality are not guessed about; "auto" keeps the first (best) copy.
 */
export function pickVersion(versions: Pick<MovieVersion, 'label'>[] | undefined, quality: Quality): number {
  if (!versions?.length || quality === 'auto') return 0
  const want = HEIGHT[quality]
  const rated = versions.map((v, i) => ({ i, h: heightOf(v.label) })).filter((x) => x.h > 0)
  const under = rated.filter((x) => x.h <= want).sort((a, b) => b.h - a.h)[0]
  return (under ?? rated.sort((a, b) => a.h - b.h)[0])?.i ?? 0
}

/** "8K", "4K", "1080p" */
export const heightLabel = (h: number) => (h >= 4320 ? '8K' : h >= 2160 ? '4K' : `${h}p`)

export type MaxResolution = 'none' | '1080p' | '720p' | '480p'
export const capHeight = (r: MaxResolution | undefined) => ({ none: 0, '1080p': 1080, '720p': 720, '480p': 480 })[r ?? 'none']

/**
 * Which level of an adaptive stream to cap at: the highest one not above `cap`, or the lowest there is when all are above it.
 * -1 = no cap (none wished, or the levels don't say their height).
 */
export function capLevel(heights: number[], cap: number): number {
  const known = heights.map((h, i) => ({ h, i })).filter((x) => x.h > 0)
  if (cap <= 0 || !known.length) return -1
  return (known.filter((x) => x.h <= cap).sort((a, b) => b.h - a.h)[0] ?? known.sort((a, b) => a.h - b.h)[0]).i
}

const TAGS = /\b(8k|4k|uhd|fhd|hd|sd|hevc|h\.?26[45]|raw|\d{2}fps|\d{3,4}p)\b/gi
/** A channel's name without its quality tags and country prefix: "UK: BBC One 8K" and "BBC One FHD" are the same channel */
export const channelBase = (name: string) =>
  name.toLowerCase().replace(/^\W*[a-z]{2,3}\s*[:|\]]\s*/, '').replace(TAGS, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The same channel under other names (usually the provider's other qualities), from the same source */
export function siblingsOf<T extends { id: string; name: string; sourceId: string }>(self: T, all: T[]): { channel: T; height: number }[] {
  const base = channelBase(self.name)
  if (!base) return []
  return all.filter((c) => c.id !== self.id && c.sourceId === self.sourceId && channelBase(c.name) === base).map((channel) => ({ channel, height: heightOf(channel.name) }))
}

/** The best other version of a channel that is not above `cap` and says its quality, or null */
export const cappedSibling = <T extends { id: string; name: string; sourceId: string }>(self: T, all: T[], cap: number): T | null =>
  siblingsOf(self, all).filter((s) => s.height > 0 && s.height <= cap).sort((a, b) => b.height - a.height)[0]?.channel ?? null
