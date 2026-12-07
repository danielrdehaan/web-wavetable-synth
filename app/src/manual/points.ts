import type { Point } from './format.ts'

// Where a part of the synth is on the screen right now (format.ts Point): its element in the docked window
// and that element's box. A part that isn't drawn (another page tab is in front, a menu is closed) isn't found.

export interface Hit { el: HTMLElement; rect: DOMRect }

const drawn = (el: Element): boolean => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }
const safe = (s: string) => s.replace(/["\\]/g, '\\$&')
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

/** The elements a point names, in document order, drawn ones only. */
function candidates(root: HTMLElement, p: Point): HTMLElement[] {
  if ('param' in p) return [...root.querySelectorAll<HTMLElement>(`[data-param="${safe(p.param)}"]`)].filter(drawn)
  if ('source' in p) return [...root.querySelectorAll<HTMLElement>(`[data-src="${safe(p.source)}"]:not(.vt-srccallout)`)].filter(drawn)
  if ('note' in p) return [...root.querySelectorAll<HTMLElement>(`[data-note="${p.note}"]`)].filter(drawn)
  let found: HTMLElement[]
  try { found = [...root.querySelectorAll<HTMLElement>(p.css ?? '*')].filter(drawn) } catch { return [] }
  if (p.text == null) return found
  const want = clean(p.text)
  // An element's own words: its text, or the name it carries for a screen reader or a tooltip.
  const says = (el: HTMLElement) => [clean(el.textContent), clean(el.getAttribute('aria-label')), clean(el.getAttribute('title'))]
  const exact = found.filter((el) => says(el).includes(want))
  // With no selector every ancestor of the text matches too: the innermost one is the part.
  const inner = (list: HTMLElement[]) => (p.css ? list : list.filter((el) => !list.some((x) => x !== el && el.contains(x))))
  if (exact.length) return inner(exact)
  return p.css ? found.filter((el) => clean(el.textContent).includes(want)) : []
}

/** The part a point names, or null while it isn't on screen. */
export function resolvePoint(root: HTMLElement | null, p: Point | null | undefined): Hit | null {
  if (!root || !p) return null
  const list = candidates(root, p)
  const el = list['nth' in p && p.nth ? p.nth : 0]
  return el ? { el, rect: el.getBoundingClientRect() } : null
}
