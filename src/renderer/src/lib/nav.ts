// Spatial navigation: arrow keys move focus like a TV remote. Overlays mark themselves with
// data-nav-scope to trap focus inside.
//
// Rules that make it predictable on a TV:
//  - Up/Down go to what is straight above/below (same column), Left/Right stay in the same row; only
//    when nothing lines up does focus jump to the nearest thing in that direction (e.g. up to the menu).
//  - The focused row is scrolled to the middle of the screen, so it never ends up behind the menu bar.
//  - Closing an overlay (Back) puts focus back where it was; a fresh screen starts on its main content.

type Dir = 'up' | 'down' | 'left' | 'right'
const KEYS: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([type=hidden]):not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'

const isText = (el: Element) =>
  (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'range'].includes(el.type)) || el instanceof HTMLTextAreaElement

interface Score {
  /** distance to the next level in that direction (0 = touching) */
  gap: number
  /** sideways distance between the two (0 = they overlap, i.e. line up) */
  side: number
  centre: number
}

/** Where b lies relative to a in direction dir, or null if it isn't in that direction */
export function score(a: DOMRect, b: DOMRect, dir: Dir): Score | null {
  const acx = a.left + a.width / 2, acy = a.top + a.height / 2
  const bcx = b.left + b.width / 2, bcy = b.top + b.height / 2
  const across = (lo1: number, hi1: number, lo2: number, hi2: number) => Math.max(0, Math.max(lo1, lo2) - Math.min(hi1, hi2))
  switch (dir) {
    case 'up':
      if (bcy >= acy - 1 || b.top >= a.top) return null
      return { gap: Math.max(0, a.top - b.bottom), side: across(a.left, a.right, b.left, b.right), centre: Math.abs(acx - bcx) }
    case 'down':
      if (bcy <= acy + 1 || b.bottom <= a.bottom) return null
      return { gap: Math.max(0, b.top - a.bottom), side: across(a.left, a.right, b.left, b.right), centre: Math.abs(acx - bcx) }
    case 'left':
      if (bcx >= acx - 1 || b.left >= a.left) return null
      return { gap: Math.max(0, a.left - b.right), side: across(a.top, a.bottom, b.top, b.bottom), centre: Math.abs(acy - bcy) }
    case 'right':
      if (bcx <= acx + 1 || b.right <= a.right) return null
      return { gap: Math.max(0, b.left - a.right), side: across(a.top, a.bottom, b.top, b.bottom), centre: Math.abs(acy - bcy) }
  }
}

/**
 * Where focus goes: among the things on the nearest level in that direction (the next row up/down,
 * the next column left/right), the one that lines up best. Something lined up but further away
 * (the menu bar above the big title image) never wins over the level in between.
 */
export function pick(a: DOMRect, rects: DOMRect[], dir: Dir): number {
  // Left/Right only move within what lines up (the same row); at the end of a row nothing happens,
  // instead of jumping to whatever happens to be further right (like the profile button)
  const sideways = dir === 'left' || dir === 'right'
  const scores = rects.map((r) => {
    const s = score(a, r, dir)
    return s && sideways && s.side > 0 ? null : s
  })
  let nearest = Infinity
  for (const s of scores) if (s && s.gap < nearest) nearest = s.gap
  if (nearest === Infinity) return -1
  // the level: everything within a little of the nearest gap (items in a row aren't always pixel-equal)
  const level = nearest + 40
  let best = -1, bestSide = Infinity, bestCentre = Infinity
  scores.forEach((s, i) => {
    if (!s || s.gap > level) return
    if (s.side < bestSide || (s.side === bestSide && s.centre < bestCentre)) (best = i), (bestSide = s.side), (bestCentre = s.centre)
  })
  return best
}

const visible = (el: HTMLElement) => el.tabIndex >= 0 && el.offsetWidth > 0 && el.offsetHeight > 0

/**
 * Moves every scrolling ancestor of `el` just far enough that it lies inside its visible area, with room for the focus ring (and
 * on the page itself, below the menu bar). Does nothing when it already does. Compared with the scroller's own rectangle, so it
 * does not matter how the TV scales the page.
 */
export function keepInView(el: HTMLElement) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p)
    const sx = /auto|scroll/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1
    const sy = /auto|scroll/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1
    if (!sx && !sy) continue
    const c = p.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    if (sx) {
      const left = r.left - (c.left + 72)
      const right = r.right - (c.right - 72)
      if (left < 0) p.scrollLeft += left
      else if (right > 0) p.scrollLeft += Math.min(right, r.left - (c.left + 72)) // never so far that the left edge goes out
    }
    if (sy) {
      // a scroller that starts at the top of the screen runs under the menu bar
      const top = r.top - (c.top + (c.top < 60 ? 110 : 16))
      const bottom = r.bottom - (c.bottom - (c.top < 60 ? 56 : 16))
      if (top < 0) p.scrollTop += top
      else if (bottom > 0) p.scrollTop += Math.min(bottom, r.top - (c.top + (c.top < 60 ? 110 : 16)))
    }
  }
}

/** Scrolled out of a list that focus is not in: it has a position on the page but nothing of it is on screen */
function clipped(el: HTMLElement, r: DOMRect, from: Element) {
  for (let p = el.parentElement; p && !p.contains(from); p = p.parentElement) {
    const cs = getComputedStyle(p)
    if (!/auto|scroll|hidden/.test(cs.overflowX + cs.overflowY)) continue
    const c = p.getBoundingClientRect()
    if (r.bottom <= c.top + 1 || r.top >= c.bottom - 1 || r.right <= c.left + 1 || r.left >= c.right - 1) return true
  }
  return false
}

export function initSpatialNav() {
  const tv = () => document.documentElement.dataset.device === 'tv'
  // where focus was outside any overlay, to return to it when the overlay closes
  let lastOutside: HTMLElement | null = null
  // last focused element per group, to come back to it
  const lastIn = new WeakMap<Element, HTMLElement>()
  let lastFocused: HTMLElement | null = null
  const onFocus = (e: FocusEvent) => {
    const t = e.target as HTMLElement
    if (!(t instanceof HTMLElement)) return
    lastFocused = t
    const sc = t.closest('[data-nav-scope]')
    if (sc) lastIn.set(sc, t)
    else lastOutside = t
    const g = t.closest('[data-nav-group]')
    if (g) lastIn.set(g, t)
  }

  // A held arrow key repeats faster than a slow TV can lay out and paint each step; those presses would
  // queue up and focus would keep running after the key is released. Repeats get one move per frame (separate
  // presses always count).
  let busy = false
  const onKey = (e: KeyboardEvent) => {
    const dir = KEYS[e.key]
    if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
    const active = document.activeElement as HTMLElement | null
    if (active && (active.closest('[data-nav-ignore]') || (isText(active) && !(active as HTMLInputElement).readOnly && (dir === 'left' || dir === 'right')))) return
    const scopes = document.querySelectorAll<HTMLElement>('[data-nav-scope]')
    const scope: ParentNode = scopes[scopes.length - 1] ?? document
    e.preventDefault()
    if (busy && e.repeat) return
    busy = true
    requestAnimationFrame(() => (busy = false))

    if (!active || active === document.body || !(scope as Node).contains(active)) {
      // back from an overlay: where we were; otherwise the screen's main content, not the menu bar
      if (!scopes.length && lastOutside?.isConnected && visible(lastOutside)) return void lastOutside.focus()
      const main = scopes.length ? scope : document.querySelector('main') ?? document
      const first = main.querySelector<HTMLElement>('[data-nav-default]:not([disabled])') ?? [...main.querySelectorAll<HTMLElement>(FOCUSABLE)].find(visible)
      return void first?.focus()
    }

    const items = [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el !== active && el.tabIndex >= 0)
    const rect = new Map(items.map((el) => [el, el.getBoundingClientRect()]))
    const shown = (el: HTMLElement) => { const r = rect.get(el)!; return r.width > 0 && r.height > 0 && !clipped(el, r, active) }
    for (let i = items.length - 1; i >= 0; i--) if (!shown(items[i])) items.splice(i, 1)
    const ok = new Set(items)
    // A group (category list, info panel) counts as one target and is entered at its entry point or where
    // you last were in it: Left from the channel list goes to the selected category, not the nearest one
    const here = active.closest('[data-nav-group]')
    const targets: { el: HTMLElement; group?: HTMLElement }[] = []
    const groups = new Set<Element>()
    for (const el of items) {
      const g = el.closest<HTMLElement>('[data-nav-group]')
      if (!g || g === here) targets.push({ el })
      else if (!groups.has(g)) groups.add(g), targets.push({ el, group: g })
    }
    const from = active.getBoundingClientRect()
    const boxes = targets.map((t) => (t.group ? t.group.getBoundingClientRect() : rect.get(t.el)!))
    // Down never slips sideways into a list or panel beside the page (the last row would jump to the categories)
    if (dir === 'down') for (let j = targets.length - 1; j >= 0; j--) {
      const crosses = targets[j].group || (here && !here.contains(targets[j].el))
      if (crosses && score(from, boxes[j], dir)?.side) targets.splice(j, 1), boxes.splice(j, 1)
    }
    // Up/Down stay in the page that scrolls while it has more that way: rows scrolled far above are still nearer
    // than the menu bar
    let page = dir === 'up' || dir === 'down' ? active.parentElement : null
    while (page && !(/auto|scroll/.test(getComputedStyle(page).overflowY) && page.scrollHeight > page.clientHeight + 1)) page = page.parentElement
    const inPage = page ? targets.map((_, j) => j).filter((j) => page!.contains(targets[j].el)) : []
    let i = inPage[pick(from, inPage.map((j) => boxes[j]), dir)] ?? -1
    if (i < 0) i = pick(from, boxes, dir)
    if (i < 0) return
    let best = targets[i].el
    const g = targets[i].group
    if (g) {
      const inside = items.filter((el) => g.contains(el))
      const last = lastIn.get(g)
      const entry = g.querySelector<HTMLElement>('[data-nav-entry]')
      if (last && last.isConnected && ok.has(last) && g.contains(last)) best = last
      else if (entry && ok.has(entry)) best = entry
      else best = inside[Math.max(0, pick(from, inside.map((el) => rect.get(el)!), dir))] ?? best
    }
    best.focus({ preventScroll: true })
    if (tv()) {
      // TVs: rows move to the middle of the screen (never under the menu bar), and jump instead of gliding
      best.scrollIntoView({ block: dir === 'up' || dir === 'down' ? 'center' : 'nearest', inline: 'nearest', behavior: 'auto' })
      // ... and then checked: the selected card (with its focus ring) must really be inside what is shown. Again a frame later,
      // when a list has drawn its new rows and moved things around.
      keepInView(best)
      requestAnimationFrame(() => best.isConnected && keepInView(best))
    } else best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }
  // TVs: when an overlay closes, its focused button disappears and focus falls to the page; put it back at once
  const mo = new MutationObserver(() => {
    // only when the focused element was removed (an overlay closed), not after a deliberate blur
    if (!tv() || document.activeElement !== document.body || !lastFocused || lastFocused.isConnected) return
    // lastFocused stays until focus lands somewhere: a closing player is still on the page for a moment
    const scopes = document.querySelectorAll<HTMLElement>('[data-nav-scope]')
    const top = scopes[scopes.length - 1]
    // back to where you were on the layer that is now on top (e.g. Play on the film page), or on the page
    const back = top ? lastIn.get(top) ?? top.querySelector<HTMLElement>('[data-nav-default]:not([disabled])') : lastOutside
    if (back?.isConnected && visible(back)) back.focus({ preventScroll: true })
    else if (!top && lastOutside && !rebuilt) rebuilt = window.setTimeout(findAgain, 250)
  })
  // TVs drop the page while a film plays and build it again afterwards: look for the same thing on the new page
  let rebuilt = 0
  const findAgain = () => {
    rebuilt = 0
    const main = document.querySelector('main')
    if (document.activeElement !== document.body || !lastOutside || !main) return
    const all = [...main.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible)
    const back = all.find((el) => el.textContent === lastOutside!.textContent) ?? main.querySelector<HTMLElement>('[data-nav-entry]') ?? all[0]
    if (!back) return
    back.focus({ preventScroll: true })
    keepInView(back)
  }
  mo.observe(document.body, { childList: true, subtree: true })
  window.addEventListener('keydown', onKey)
  window.addEventListener('focusin', onFocus)
  return () => {
    mo.disconnect()
    clearTimeout(rebuilt)
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('focusin', onFocus)
  }
}
