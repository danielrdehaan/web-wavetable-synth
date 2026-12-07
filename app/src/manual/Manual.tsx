import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useEngine } from '../engine/EngineContext'
import { MidiInput } from '../engine/MidiInput'
import { noteVelocity } from '../engine/velocity'
import { APP_NAME } from '../name'
import { VitalBody } from '../sim/VitalSim'
import { useVital } from '../sim/vital/ctx'
import { PARAMS } from '../sim/vital/params'
import { useSkin } from '../sim/vital/skin'
import { checkPasses, isInstant, type ManualState } from './checks'
import type { Act, Concept, IndexEntry, Manual as ManualData, ManualSet, Page, Phrase, Point, PointRef, Start, Turn, UiPatch } from './format'
import { PHRASES } from './format'
import { PHRASE_DEFS, usePhrase } from './phrases'
import { resolvePoint, type Hit } from './points'
import { MANUAL_VERSION } from './version'
import { Figure } from './Figure'
import './manual.css'

// The synth's manual: the real synth (the same window as the app, played by the engine) stays docked beside
// the page's text while the text scrolls. The pages are Markdown files built into web/manual/manual.json by
// tools/manual-build.mjs (format.ts is their format); `?page=<slug>` picks one.
//   - a part's name in the text rings that part on the synth while it's pointed at; a click on the name brings
//     the part on screen first when it's on another page tab (or opens the menu it is in);
//   - "What's this?" turns it round: point at a part of the synth to see what it is, click to go to where the
//     manual explains it, on whichever page that is;
//   - a "Your turn" exercise is done either by the reader ("Try it yourself" puts the synth at the exercise's
//     start, its steps tick as they're done, and a confirmation shows once all are), or by a cursor on the
//     screen ("Watch it done" walks through the same steps on the real synth);
//   - Play holds a note or loops a short phrase, so a control can be heard while it's moved;
//   - the expand button opens the synth over the whole page; Esc or the button goes back.
// The synth keeps its settings from page to page (the store is one for the visit).

const HOLD_MS = 600
/** The window's shape: the synth's stage is 1000 × 606. */
const ASPECT = 1000 / 606

// ---- small drawings ----------------------------------------------------------------------------------

function Icon({ d, size = 14, fill = false }: { d: string; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
const I = {
  check: 'M20 6 9 17l-5-5',
  circle: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
  left: 'm15 18-6-6 6-6',
  right: 'm9 18 6-6-6-6',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  close: 'M18 6 6 18M6 6l12 12',
  play: 'M6 4l14 8-14 8Z',
  stop: 'M6 6h12v12H6Z',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01',
  pointer: 'm4 4 7.1 17 2.5-7.4L21 11.1Z',
  expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  collapse: 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7',
}

// ---- the text ----------------------------------------------------------------------------------------

interface Pointing { key: string; from: 'text' | 'synth' }
interface TextCtx {
  points: Record<string, IndexEntry>
  pointed: Pointing | null
  point: (p: Pointing | null) => void
  /** Bring a part on screen (its page tab in front, its menu open). */
  bring: (key: string) => void
  /** Go to a page of the manual (and a section of it). */
  go: (slug: string, section?: string) => void
  concepts: Record<string, Concept>
  /** The concept open under the synth, if any. */
  concept: string | null
  /** Open a concept's explanation under the synth. */
  explain: (key: string) => void
  /** Say (or stop saying) a concept's one sentence while its name is pointed at. */
  hint: (key: string | null) => void
}
const Ctx = createContext<TextCtx>({ points: {}, pointed: null, point: () => {}, bring: () => {}, go: () => {}, concepts: {}, concept: null, explain: () => {}, hint: () => {} })

/** An idea of synthesis named in the text: pointing at it says what it is in a sentence, a click opens its
 *  explanation under the synth. */
function ConceptLink({ k, children }: { k: string; children: ReactNode }) {
  const { concepts, concept, explain, hint } = useContext(Ctx)
  if (!concepts[k]) return <span className="syn-idea missing" title={`No concept named ${k}`}>{children}</span>
  return (
    <span className={`syn-idea${concept === k ? ' on' : ''}`} data-concept={k} tabIndex={0} role="button"
      onPointerEnter={() => hint(k)} onPointerLeave={() => hint(null)} onFocus={() => hint(k)} onBlur={() => hint(null)}
      onClick={() => explain(k)} onKeyDown={(e) => { if (e.key === 'Enter') explain(k) }}>
      {children}
    </span>
  )
}

/** A part's name in the text: pointing at it (or focusing it) rings the part on the synth; a click brings the
 *  part on screen when it isn't. */
function Term({ k, children }: { k: string; children: ReactNode }) {
  const { points, pointed, point, bring } = useContext(Ctx)
  if (!points[k]) return <span className="syn-term missing" title={`No part named ${k}`}>{children}</span>
  return (
    <span className={`syn-term${pointed?.key === k ? ' on' : ''}`} data-term={k} tabIndex={0} role="button"
      onPointerEnter={() => point({ key: k, from: 'text' })} onPointerLeave={() => point(null)}
      onClick={() => { bring(k); point({ key: k, from: 'text' }) }}
      onKeyDown={(e) => { if (e.key === 'Enter') { bring(k); point({ key: k, from: 'text' }) } }}
      onFocus={() => point({ key: k, from: 'text' })} onBlur={() => point(null)}>
      {children}
    </span>
  )
}

function ManualLink({ href, children }: { href?: string; children?: ReactNode }) {
  const { go } = useContext(Ctx)
  if (href?.startsWith('syn:')) return <Term k={href.slice(4)}>{children}</Term>
  if (href?.startsWith('concept:')) return <ConceptLink k={href.slice(8)}>{children}</ConceptLink>
  if (href?.startsWith('page:')) {
    const [slug, section] = href.slice(5).split('#')
    return <a className="syn-xref" href={`?page=${slug}${section ? `#${section}` : ''}`} onClick={(e) => { e.preventDefault(); go(slug, section) }}>{children}</a>
  }
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>
}

const MD: Components = {
  a: ManualLink,
  blockquote: ({ children }) => <div className="syn-aside">{children}</div>,
  code: ({ children }) => <kbd>{children}</kbd>,
  table: ({ children }) => <div className="syn-table"><table>{children}</table></div>,
}
const MD_INLINE: Components = { ...MD, p: ({ children }) => <>{children}</> }
const keepLinks = (url: string) => (/^(syn|page|concept):/.test(url) ? url : defaultUrlTransform(url))

/** The manual's Markdown: syn: links ring parts, page: links go to other pages, a blockquote is a note, inline
 *  code a key. `inline`: a step's text, without the paragraph round it. */
function Md({ text, inline = false }: { text: string; inline?: boolean }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={keepLinks} components={inline ? MD_INLINE : MD}>{text}</ReactMarkdown>
}

// ---- where things are ----------------------------------------------------------------------------------

const FX_IDS = /^(chorus|compressor|delay|distortion|eq|flanger|phaser|reverb|filter_fx)_/

/** The interface state that puts a control or a modulation source on screen, read from its id: the LFO,
 *  envelope or random tab it is on, and the page tab its section is on. */
function inferShow(p: Point): UiPatch | null {
  const id = 'param' in p ? p.param : 'source' in p ? p.source : null
  if (!id) return null
  let m: RegExpExecArray | null
  if ((m = /^lfo_(\d)/.exec(id))) return { lfo: Number(m[1]) - 1 }
  if ((m = /^env_(\d)/.exec(id))) return { env: Number(m[1]) - 1 }
  if ((m = /^random_(\d)/.exec(id))) return { rand: Number(m[1]) - 1 }
  if (!('param' in p)) return null
  if (FX_IDS.test(id)) return { page: 'effects' }
  if (/^(osc_\d|sample|filter_[12])_/.test(id)) return { page: 'voice' }
  if (/^modulation_\d+_/.test(id)) return { page: 'matrix' }
  return null
}

/** Whether a found part can be seen: inside the window, and not scrolled out of a box that clips it. */
function inView(root: HTMLElement, hit: Hit): boolean {
  const x = hit.rect.left + hit.rect.width / 2, y = hit.rect.top + hit.rect.height / 2
  for (let el: HTMLElement | null = hit.el.parentElement; el; el = el === root ? null : el.parentElement) {
    if (el !== root) { const o = getComputedStyle(el); if (o.overflowX === 'visible' && o.overflowY === 'visible') continue }
    const r = el.getBoundingClientRect()
    if (x < r.left - 1 || x > r.right + 1 || y < r.top - 1 || y > r.bottom + 1) return false
  }
  // Something drawn over it (the wavetable editor, a browser, a menu, the About box) hides it: whatever is on
  // top at its middle must belong to the same layer of the window as the part does.
  const layer = (el: Element | null): Element | null => { while (el && el.parentElement !== root) el = el.parentElement; return el }
  const top = document.elementsFromPoint(x, y).find((el) => root.contains(el) && el !== root)
  if (top && layer(top) !== layer(hit.el)) return false
  return true
}

// ---- presses, as a mouse makes them --------------------------------------------------------------------

function press(el: Element, x: number, y: number, o: { alt?: boolean } = {}) {
  const base = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, altKey: !!o.alt, view: window }
  const ptr = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true }
  el.dispatchEvent(new PointerEvent('pointerdown', { ...ptr, buttons: 1 }))
  el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }))
  el.dispatchEvent(new PointerEvent('pointerup', { ...ptr, buttons: 0 }))
  el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }))
  el.dispatchEvent(new MouseEvent('click', { ...base, buttons: 0, detail: 1 }))
}
const rightClick = (el: Element, x: number, y: number) =>
  el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2, view: window }))
/** The part of a control a press lands on: a selector opens its menu from its name, not its arrows. */
const pressTarget = (el: HTMLElement): HTMLElement => (el.classList.contains('vt-sel') ? el.querySelector<HTMLElement>('.nm') ?? el : el)

interface TurnAt { id: string; turn: Turn }
/** A page's exercises, each under an id of the page, its section and its place in it. */
function turnsOf(page: Page): Map<string, Turn> {
  const out = new Map<string, Turn>()
  for (const s of page.sections) s.segments.forEach((g, i) => { if ('turn' in g) out.set(`${page.slug}/${s.id}/${i}`, g.turn) })
  return out
}

const TIP_W = 250
const TIP_H = 150
/** Where the "What's this?" hint goes against the ring round a part: under it, slid left near the right edge;
 *  above it where there's no room under. */
function tipPlace(ring: { left: number; top: number; width: number; height: number }): CSSProperties {
  const x = ring.left - 2, under = ring.top + ring.height + 2, over = ring.top - 2
  const left = Math.max(8, Math.min(x, window.innerWidth - TIP_W - 8)) - x
  if (under + 8 + TIP_H <= window.innerHeight) return { left }
  if (over - 8 - TIP_H >= 0) return { left, top: 'auto', bottom: 'calc(100% + 8px)' }
  return { left, top: 'auto', bottom: under - (window.innerHeight - 8) }
}

function usePageParam(): [string | null, (slug: string) => void] {
  const read = () => new URLSearchParams(location.search).get('page')
  const [slug, setSlug] = useState(read)
  useEffect(() => {
    const on = () => setSlug(read())
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  const go = useCallback((s: string) => {
    const u = new URL(location.href)
    u.searchParams.set('page', s)
    u.hash = ''
    history.pushState(null, '', u)
    setSlug(s)
  }, [])
  return [slug, go]
}

type Cursor = { x: number; y: number; down: boolean; dragging: boolean; say: string; carry?: string; finished?: boolean }

export function Manual() {
  const api = useVital()
  const { status: sound, error: soundError, engine, ctx: audio } = useEngine()
  const skin = useSkin()
  const latest = useRef(api)
  latest.current = api

  // The manual, as built.
  const [manual, setManual] = useState<ManualData | null>(null)
  const [loadError, setLoadError] = useState('')
  useEffect(() => {
    fetch(new URL('manual.json', location.href.split(/[?#]/)[0]), { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<ManualData> })
      .then(setManual)
      .catch(() => setLoadError('The manual hasn’t been built. Run: node tools/manual-build.mjs'))
  }, [])
  const [slug, setSlug] = usePageParam()
  const page = manual ? manual.pages.find((p) => p.slug === slug) ?? manual.pages[0] : undefined
  const points = useMemo(() => manual?.points ?? {}, [manual])
  const pointsRef = useRef(points)
  pointsRef.current = points
  // The concept open under the synth: an idea of synthesis explained apart from the page. Opening one from
  // another keeps the way back.
  const concepts = useMemo(() => manual?.concepts ?? {}, [manual])
  const [trail, setTrail] = useState<string[]>(() => { const k = new URLSearchParams(location.search).get('concept'); return k ? [k] : [] })
  const [browsing, setBrowsing] = useState(false)
  const conceptKey = trail.length && concepts[trail[trail.length - 1]] ? trail[trail.length - 1] : null
  const concept = conceptKey ? concepts[conceptKey] : null
  const explain = useCallback((key: string) => { setBrowsing(false); setTrail((t) => (t[t.length - 1] === key ? t : [...t.filter((k) => k !== key), key])) }, [])
  useEffect(() => {
    const u = new URL(location.href)
    if (conceptKey) u.searchParams.set('concept', conceptKey); else u.searchParams.delete('concept')
    if (u.href !== location.href) history.replaceState(null, '', u)
  }, [conceptKey, slug])
  const conceptBox = useRef<HTMLDivElement>(null)
  useEffect(() => { conceptBox.current?.scrollTo({ top: 0 }) }, [conceptKey, browsing])
  const [hinted, hint] = useState<string | null>(null)
  const turns = useMemo(() => {
    const out = page ? turnsOf(page) : new Map<string, Turn>()
    concept?.segments.forEach((g, i) => { if ('turn' in g) out.set(`concept/${concept.key}/${i}`, g.turn) })
    return out
  }, [page, concept])
  const turnsRef = useRef(turns)
  turnsRef.current = turns
  useEffect(() => { document.title = page ? `${page.title} · ${APP_NAME} Manual` : `${APP_NAME} Manual` }, [page])

  // The docked window, and the parts in it.
  const dockRef = useRef<HTMLDivElement>(null)
  const root = () => latest.current.rootRef.current
  const pointOf = (ref: PointRef): Point | null => (typeof ref === 'string' ? pointsRef.current[ref]?.point ?? null : ref)
  /** Where a part is on the screen right now (null while it can't be seen): its middle, its box, its element. */
  const hitOf = (ref: PointRef) => {
    const r = root(), hit = r ? resolvePoint(r, pointOf(ref)) : null
    if (!r || !hit || !inView(r, hit)) return null
    return { x: hit.rect.left + hit.rect.width / 2, y: hit.rect.top + hit.rect.height / 2, el: hit.el, rect: hit.rect }
  }
  const hitOfRef = useRef(hitOf)
  hitOfRef.current = hitOf

  /** Put a part on screen: nothing left open over the window, its page tab (or modulator tab) in front, then,
   *  for a part inside a menu, the press that opens the menu. */
  const bringRef = useRef<(ref: PointRef) => Promise<void>>(async () => {})
  bringRef.current = async (ref: PointRef) => {
    if (hitOf(ref)) return
    const def = typeof ref === 'string' ? pointsRef.current[ref] : undefined
    const point = pointOf(ref)
    if (!point) return
    const show = def?.show ?? inferShow(point)
    const a = latest.current
    const over = a.ui.presetBrowser || a.ui.bankExporter || a.ui.wtEdit != null || a.ui.about
    if (show || over) a.setUi({ presetBrowser: undefined, bankExporter: undefined, wtEdit: undefined, about: undefined, ...(show ?? {}) })
    if (!def?.open) return
    await new Promise<void>((r) => { window.setTimeout(r, 120) })
    if (hitOf(ref)) return
    const opener = 'click' in def.open ? def.open.click : def.open.menu
    await bringRef.current(opener)
    await new Promise<void>((r) => { window.setTimeout(r, 120) })
    const hit = hitOf(opener)
    if (!hit) return
    if ('click' in def.open) press(pressTarget(hit.el), hit.x, hit.y)
    else rightClick(hit.el, hit.x, hit.y)
  }
  const bring = useCallback((key: string) => { void bringRef.current(key) }, [])

  // The full window: the synth over the whole page. Esc leaves it (unless it is leaving a text field or
  // closing a menu first).
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (!full) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || latest.current.menu) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      setFull(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [full])

  // On a phone the full window asks the browser for a page as wide as the synth's own window (and wide enough
  // that its height fits too), so the synth fills the screen at its own layout; the page's width comes back on
  // leaving. Turned on its side the phone shows it largest.
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
    if (!full || !meta || Math.min(window.screen.width, window.screen.height) > 600) return
    const was = meta.content
    meta.content = `width=${Math.max(1000, Math.ceil(730 * (window.innerWidth / Math.max(1, window.innerHeight))))}`
    return () => { meta.content = was }
  }, [full])

  // Play: a held note or a looped phrase, at the synth's tempo.
  const [playing, setPlaying] = useState(false)
  const [phrase, setPhrase] = useState<Phrase>('note')
  usePhrase(playing, phrase, engine, audio, () => (latest.current.v.beats_per_minute ?? 2) * 60, api.patch.id)

  // "Your turn". `trying`: the exercise the reader is doing themselves (only its steps tick); `watching`: the
  // one the cursor is walking through. Ticks stay once earned, until that exercise is started again.
  const [trying, setTrying] = useState<string | null>(null)
  const [watching, setWatching] = useState<string | null>(null)
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set())
  const turn = useRef({ trying, watching })
  turn.current = { trying, watching }
  const [asking, setAsking] = useState(false)
  /** The values the exercise started from (for `changed`), and whether they've been read yet. */
  const initial = useRef<Record<string, number>>(api.v)
  const settled = useRef(true)

  /** A start's (or a set's) values, routings and interface state, put on the synth as it stands. */
  const apply = (s: Start | ManualSet) => {
    const a = latest.current
    for (const [id, v] of Object.entries(s.values ?? {})) if (PARAMS[id] && typeof v === 'number') a.set(id, v)
    for (const m of s.mods ?? []) {
      a.addMod(m.src, m.dst)
      const i = a.getMods().findIndex((x) => x.src === m.src && x.dst === m.dst)
      if (i >= 0) a.setMod(i, { ...(m.amount != null ? { amt: Math.max(-1, Math.min(1, m.amount)) } : {}), ...(m.bipolar != null ? { bipolar: m.bipolar } : {}), ...(m.stereo != null ? { stereo: m.stereo } : {}), ...(m.bypass != null ? { bypass: m.bypass } : {}) })
    }
    if ('removeMod' in s && s.removeMod) {
      const { src, dst } = s.removeMod
      const i = a.getMods().findIndex((x) => x.src === src && x.dst === dst)
      if (i >= 0) a.removeMod(i)
    }
    if (s.ui && Object.keys(s.ui).length) a.setUi(s.ui)
  }

  /** An exercise's starting point: the init patch, then its own values, routings and interface state, in the
   *  docked window with nothing left open from before. The `changed` check compares with these values. */
  const begin = (t: Turn) => {
    const a = latest.current
    settled.current = false
    // Anything left open that a press elsewhere would close (a menu, a callout, an expanded source) closes.
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    a.closeMenu()
    a.setFocusSrc(null)
    a.init()
    apply(t.start ?? {})
    setFull(false)
    if (t.plays) setPhrase(t.plays)
    window.setTimeout(() => { initial.current = latest.current.v; settled.current = true }, 150)
  }

  const stateNow = (): ManualState => {
    const a = latest.current
    return {
      values: a.v, mods: a.mods, ui: a.ui, held: a.notes.size, initial: initial.current,
      range: (id) => { const d = PARAMS[id]; return d ? d.max - d.min : 1 },
      showing: (ref) => hitOfRef.current(ref) != null,
    }
  }
  const stateRef = useRef(stateNow)
  stateRef.current = stateNow

  // Each check of the exercise being tried is read twenty times a second; a step ticks once it has held for
  // its time.
  /** Each step's own memory (how far a `then` check has got): cleared when its exercise is started again. */
  const memosRef = useRef(new Map<string, Map<string, number>>())
  useEffect(() => {
    const since = new Map<string, number>(), memos = memosRef.current
    const id = window.setInterval(() => {
      const at = turn.current.trying, t = at ? turnsRef.current.get(at) : undefined
      if (!at || !t || turn.current.watching || !settled.current) { since.clear(); return }
      const state = stateRef.current()
      const now = performance.now()
      for (const step of t.steps) {
        const tick = `${at}:${step.key}`
        let memo = memos.get(tick)
        if (!memo) memos.set(tick, memo = new Map())
        if (!checkPasses(step.check, state, memo)) { since.delete(tick); continue }
        const from = since.get(tick) ?? now
        since.set(tick, from)
        const hold = step.ms ?? (isInstant(step.check) ? 0 : HOLD_MS)
        if (now - from >= hold) setDone((d) => (d.has(tick) ? d : new Set(d).add(tick)))
      }
    }, 50)
    return () => window.clearInterval(id)
  }, [])

  // "Watch it done": a cursor drawn on the screen goes to each step's part and does the step on the real
  // synth. Each run has a number: a newer run, Stop, Esc or leaving the page ends the one before.
  const run = useRef(0)
  const [cursor, setCursor] = useState<Cursor | null>(null)
  const stopWatching = useCallback(() => { run.current++; setWatching(null); setCursor(null) }, [])
  useEffect(() => () => { run.current++ }, [])
  useEffect(() => {
    if (!watching) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); stopWatching() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [watching, stopWatching])
  const tryIt = ({ id, turn: t }: TurnAt) => {
    stopWatching()
    begin(t)
    setDone((d) => { const next = new Set(d); for (const step of t.steps) next.delete(`${id}:${step.key}`); return next })
    for (const step of t.steps) memosRef.current.delete(`${id}:${step.key}`)
    setTrying(id)
  }

  /** `audit` (development): run fast, and tell it, for each step, whether its part was found and whether its
   *  check passed once the cursor had done it; `atStart` is told each step whose check passes before anything
   *  is done. */
  const watch = async ({ id, turn: t }: TurnAt, audit?: { step: (key: string, found: boolean, passed: boolean) => void; atStart: (key: string) => void }) => {
    const me = ++run.current
    const alive = () => run.current === me
    const wait = (ms: number) => new Promise<void>((r) => { window.setTimeout(r, audit ? Math.min(ms, 140) : ms) })
    const a = () => latest.current
    setTrying(null)
    setAsking(false)
    setWatching(id)
    begin(t)
    const auditMemos = new Map<string, Map<string, number>>()
    const memoOf = (key: string) => { let m = auditMemos.get(key); if (!m) auditMemos.set(key, m = new Map()); return m }
    const dock = dockRef.current?.getBoundingClientRect()
    setCursor({ x: (dock?.left ?? 0) + (dock?.width ?? 0) / 2, y: (dock?.top ?? 0) + (dock?.height ?? 0) / 3, down: false, dragging: false, say: 'Watch: ' + t.label.charAt(0).toLowerCase() + t.label.slice(1) + '.' })
    await wait(1400)
    if (audit) {
      await wait(200)
      const state = stateRef.current()
      for (const step of t.steps) if (checkPasses(step.check, state, memoOf(step.key))) audit.atStart(step.key)
      auditMemos.clear()
    }
    /** A part, once it shows (it may take a moment: a menu just opened, a page tab just switched). */
    const find = async (ref: PointRef, tries = 10) => {
      let hit = hitOf(ref)
      for (let i = 0; !hit && i < tries && alive(); i++) { await wait(100); hit = hitOf(ref) }
      return hit
    }
    const moveTo = (p: { x: number; y: number } | null, patch: Partial<Cursor>) => setCursor((c) => c && { ...c, ...(p ? { x: p.x, y: p.y } : {}), ...patch })
    for (const step of t.steps) {
      const act: Act = step.act
      // Where the cursor goes first.
      const first: PointRef | undefined =
        'click' in act ? act.click : 'menu' in act ? act.menu : 'pick' in act ? act.from : 'type' in act ? act.at
        : 'drag' in act ? act.at ?? { param: act.drag } : 'connect' in act ? { source: act.connect.src } : 'depth' in act ? { param: act.depth.dst }
        : 'notes' in act ? { note: act.notes[0] } : act.at
      if (first != null && !hitOf(first)) { await bringRef.current(first); await wait(150) }
      const here = first != null ? await find(first) : null
      if (!alive()) return
      moveTo(here, { down: false, dragging: false, carry: undefined, say: step.say })
      await wait(1000)
      if (!alive()) return
      let found = first == null || here != null
      let heldPass = false
      setCursor((c) => c && { ...c, down: true })
      if ('click' in act) {
        if (here) { const el = pressTarget(here.el); press(el, here.x, here.y); if (act.double) { press(el, here.x, here.y); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: here.x, clientY: here.y, detail: 2 })) } }
      } else if ('menu' in act) {
        if (here) rightClick(here.el, here.x, here.y)
      } else if ('pick' in act) {
        if (here) press(pressTarget(here.el), here.x, here.y)
        await wait(350)
        const item = await find({ css: '.vt-menuitem', text: act.pick })
        if (!alive()) return
        found = found && item != null
        if (item) {
          moveTo(item, { down: false })
          await wait(700)
          if (!alive()) return
          setCursor((c) => c && { ...c, down: true })
          press(item.el, item.x, item.y)
        }
      } else if ('set' in act) {
        a().checkpoint()
        apply(act.set)
      } else if ('notes' in act) {
        for (const n of act.notes) { noteVelocity.set(n, 0.8); a().setNote(n, true) }
        await wait(act.ms ?? 900)
        // A check on held keys is read while they are down.
        if (audit) { await wait(160); heldPass = checkPasses(step.check, stateRef.current(), memoOf(step.key)) }
        for (const n of act.notes) { a().setNote(n, false); noteVelocity.delete(n) }
      } else if ('connect' in act) {
        // Carry the source to the control, then make the routing the drop would.
        const { src, dst } = act.connect
        a().setFocusSrc(src)
        const to = hitOf({ param: dst }) ?? hitOf({ css: `[data-drop="${dst}"]` })
        found = found && to != null
        moveTo(to, { dragging: false, carry: 'drag' })
        await wait(1100)
        if (!alive()) return
        a().checkpoint()
        apply({ mods: [{ src, dst, amount: act.connect.amount ?? 0.25, bipolar: !!act.connect.bipolar }] })
      } else if ('depth' in act || 'drag' in act) {
        // A value moved a little at a time, the cursor staying on its control. A control that takes the press
        // shows its value while it moves, as it does under a real drag.
        const isDepth = 'depth' in act
        const read = (): number | undefined => {
          if (!isDepth) return a().get(act.drag)
          return a().getMods().find((x) => x.src === act.depth.src && x.dst === act.depth.dst)?.amt
        }
        const write = (v: number) => {
          if (!isDepth) { a().set(act.drag, v); return }
          const i = a().getMods().findIndex((x) => x.src === act.depth.src && x.dst === act.depth.dst)
          if (i >= 0) a().setMod(i, { amt: v })
        }
        if (isDepth) a().setFocusSrc(act.depth.src)
        const control = !isDepth && here?.el.matches(`[data-param="${act.drag}"]:not(.vt-sel):not(.vt-toggle):not(.vt-dot)`) ? here.el : null
        const ptr = { bubbles: true, cancelable: true, clientX: here?.x ?? 0, clientY: here?.y ?? 0, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, view: window }
        const from = (!isDepth && act.from != null ? act.from : read()) ?? act.to
        a().checkpoint()
        control?.dispatchEvent(new PointerEvent('pointerdown', { ...ptr, buttons: 1 }))
        setCursor((c) => c && { ...c, dragging: true })
        const t0 = performance.now(), length = audit ? 200 : 1100
        for (;;) {
          const k = Math.min(1, (performance.now() - t0) / length), ease = k * k * (3 - 2 * k)
          write(k >= 1 ? act.to : from + (act.to - from) * ease)
          await wait(30)
          if (!alive()) { control?.dispatchEvent(new PointerEvent('pointerup', { ...ptr, buttons: 0 })); return }
          if (first != null) { const p = hitOf(first); if (p) setCursor((c) => c && { ...c, x: p.x, y: p.y }) }
          if (k >= 1) break
        }
        await wait(300)
        control?.dispatchEvent(new PointerEvent('pointerup', { ...ptr, buttons: 0 }))
        control?.dispatchEvent(new PointerEvent('pointerout', { ...ptr, buttons: 0, relatedTarget: document.body }))
      } else if ('type' in act) {
        // Typing: press the part so its value becomes a field (an Alt-click on a control, the synth's own way;
        // a click or a double-click on a name), find the field the caret is in, put the text in a character at
        // a time, then Return.
        const el = here?.el
        const open = act.open ?? 'alt'
        if (el && here) {
          if (open === 'alt') el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: here.x, clientY: here.y, button: 0, buttons: 1, altKey: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, view: window }))
          else if (open === 'click') press(el, here.x, here.y)
          else if (open === 'dblclick') { press(el, here.x, here.y); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: here.x, clientY: here.y, detail: 2 })) }
        }
        const isField = (x: Element | null | undefined): x is HTMLInputElement | HTMLTextAreaElement => x instanceof HTMLInputElement || x instanceof HTMLTextAreaElement
        let field: HTMLInputElement | HTMLTextAreaElement | null = null
        for (let i = 0; i < 12 && !field && alive(); i++) {
          await wait(60)
          const now = hitOf(act.at)?.el ?? null
          const focused = document.activeElement
          field = isField(focused) && root()?.contains(focused) ? focused : isField(now) ? now : now?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea') ?? root()?.querySelector<HTMLInputElement>('input.vt-entry') ?? null
        }
        if (!alive()) return
        found = found && field != null
        if (field) {
          const put = (v: string) => {
            Object.getOwnPropertyDescriptor(field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')?.set?.call(field, v)
            field!.dispatchEvent(new Event('input', { bubbles: true }))
          }
          field.focus()
          setCursor((c) => c && { ...c, down: false })
          put('')
          let text = ''
          for (const ch of act.type) {
            text += ch
            put(text)
            await wait(70)
            if (!alive()) return
          }
          if (act.enter !== false) {
            await wait(250)
            field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
            await wait(60)
            // A field that commits when it loses the caret blurs itself on Return; where the page isn't the
            // focused window that blur never reaches it, so it is told here.
            if (field.isConnected) field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, cancelable: true }))
          }
        }
      }
      await wait(250)
      if (!alive()) return
      if (audit) {
        await wait(160)
        // Every step's check is read after every act, as the reader's are all the time: a `then` check
        // remembers how far it has got.
        const state = stateRef.current()
        let passed = false
        for (const other of t.steps) {
          const ok = checkPasses(other.check, state, memoOf(other.key))
          if (other === step) passed = ok || heldPass
        }
        audit.step(step.key, found, passed)
      }
      setCursor((c) => c && { ...c, down: false, dragging: false, carry: undefined })
      await wait(1100)
      if (!alive()) return
    }
    setCursor((c) => c && { ...c, say: 'Now try it yourself.', finished: true })
    await wait(3200)
    if (!alive()) return
    // A menu the walkthrough opened closes as it would for a press elsewhere.
    a().closeMenu()
    stopWatching()
  }

  // Development: `await __synManualAudit()` in the console walks every exercise of the page, fast, and returns
  // what went wrong: a step whose check already passes at the start, a step whose check didn't pass after the
  // cursor did it (and whether its part was found), and the parts the page names that could never be put on
  // screen.
  const auditRef = useRef<(scope?: 'concept') => Promise<string[]>>(async () => [])
  auditRef.current = async (scope) => {
    const out: string[] = []
    const settle = (ms: number) => new Promise<void>((r) => { window.setTimeout(r, ms) })
    // `scope` "concept": only the open concept's exercises and the parts it names; else the page's.
    const inScope = (id: string) => (scope === 'concept') === id.startsWith('concept/')
    const named = new Set([...document.querySelectorAll<HTMLElement>(scope === 'concept' ? '.syn-concept [data-term]' : '.syn-text [data-term]')].map((el) => el.dataset.term!))
    if (scope !== 'concept') for (const e of Object.values(pointsRef.current)) if (e.page === page?.slug) named.add(e.key)
    const seen = new Set<string>()
    const look = () => { for (const k of named) if (!seen.has(k) && hitOf(k)) seen.add(k) }
    look()
    for (const [id, t] of turnsRef.current) {
      if (!inScope(id)) continue
      await watch({ id, turn: t }, {
        atStart: (step) => out.push(`${id} step "${step}": its check already passes at the start`),
        step: (step, found, passed) => {
          look()
          if (!passed) out.push(`${id} step "${step}": its check didn't pass after the cursor did it${found ? '' : " (its part wasn't found)"}`)
        },
      })
      // The walkthrough closes a menu it left open: what was under it shows now.
      await settle(150)
      look()
    }
    stopWatching()
    // What no exercise showed: ask for each part in turn, from the init patch.
    latest.current.init()
    await settle(150)
    for (const k of named) {
      if (seen.has(k)) continue
      latest.current.closeMenu()
      await settle(90)
      await bringRef.current(k)
      await settle(260)
      if (hitOf(k)) seen.add(k)
      else out.push(`syn:${k} couldn't be put on screen`)
    }
    latest.current.closeMenu()
    return out
  }
  useEffect(() => {
    const w = window as unknown as { __synManualAudit?: (scope?: 'concept') => Promise<string[]> }
    w.__synManualAudit = (scope) => auditRef.current(scope)
    return () => { delete w.__synManualAudit }
  }, [])

  // Pointing: a name in the text (or, in "What's this?", a part of the synth) rings the part, wherever it is
  // right now.
  const [pointed, point] = useState<Pointing | null>(null)
  const [ring, setRing] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  useEffect(() => {
    if (!pointed || !pointsRef.current[pointed.key]) { setRing(null); return }
    const read = () => {
      const hit = hitOfRef.current(pointed.key)
      setRing((was) => {
        if (!hit) return null
        const next = { left: hit.rect.left, top: hit.rect.top, width: hit.rect.width, height: hit.rect.height }
        return was && Math.abs(was.left - next.left) < 0.5 && Math.abs(was.top - next.top) < 0.5 && Math.abs(was.width - next.width) < 0.5 && Math.abs(was.height - next.height) < 0.5 ? was : next
      })
    }
    read()
    const id = window.setInterval(read, 100)
    return () => window.clearInterval(id)
  }, [pointed])

  /** The part of the synth under a point of the screen: the innermost element there that some point of the
   *  index names. */
  const entryAt = (x: number, y: number): IndexEntry | null => {
    const r = root()
    if (!r) return null
    const all = Object.values(pointsRef.current)
    const keyOf = (el: Element): IndexEntry | null => {
      const param = el.getAttribute('data-param'), src = el.getAttribute('data-src'), note = el.getAttribute('data-note')
      for (const e of all) {
        const p = e.point
        if ('param' in p) { if (param === p.param) return e }
        else if ('source' in p) { if (src === p.source) return e }
        else if ('note' in p) { if (note === String(p.note)) return e }
        else if (p.css || p.text) {
          if (p.css) { try { if (!el.matches(p.css)) continue } catch { continue } }
          if (resolvePoint(r, p)?.el === el) return e
        }
      }
      return null
    }
    for (const top of document.elementsFromPoint(x, y)) {
      if (!r.contains(top)) continue
      for (let el: Element | null = top; el && el !== r.parentElement; el = el.parentElement) { const e = keyOf(el); if (e) return e }
    }
    return null
  }

  // Going somewhere in the manual: a page, a section of it, or the place a part is explained. The move waits
  // for the page to be drawn.
  const [flash, setFlash] = useState<string | null>(null)
  const jump = useRef<{ term?: string; section?: string } | null>(null)
  const land = useCallback(() => {
    const j = jump.current
    if (!j) return
    jump.current = null
    const el = (j.term ? document.querySelector<HTMLElement>(`.syn-text [data-term="${j.term}"]`) : null) ?? (j.section ? document.getElementById(`syn-${j.section}`) : null)
    if (el) el.scrollIntoView({ block: j.term ? 'center' : 'start', behavior: 'smooth' })
    else window.scrollTo({ top: 0 })
    const lit = j.section ?? null
    setFlash(lit)
    if (lit) window.setTimeout(() => setFlash((f) => (f === lit ? null : f)), 2200)
  }, [])
  const [contents, setContents] = useState(false)
  useEffect(() => {
    if (!contents) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setContents(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [contents])
  const go = useCallback((to: string, section?: string, term?: string) => {
    setContents(false)
    stopWatching()
    setTrying(null)
    jump.current = { section, term }
    if (to === page?.slug) land()
    else { setSlug(to); window.scrollTo({ top: 0 }) }
  }, [page?.slug, land, setSlug, stopWatching])
  // A page opens with the part it is about on screen (its page tab in front), and at the place asked for.
  const pageShow = useRef<UiPatch | undefined>(undefined)
  pageShow.current = page?.show
  useEffect(() => {
    if (!page) return
    if (pageShow.current) latest.current.setUi({ presetBrowser: undefined, bankExporter: undefined, wtEdit: undefined, about: undefined, ...pageShow.current })
    if (!jump.current && location.hash.length > 1) jump.current = { section: location.hash.slice(1) }
    land()
  }, [page?.slug, land]) // eslint-disable-line react-hooks/exhaustive-deps
  const goToEntry = (e: IndexEntry) => {
    setAsking(false)
    setFull(false)
    point(null)
    go(e.page, e.section ?? undefined, e.key)
  }
  const pointedEntry = pointed ? points[pointed.key] : undefined

  // The contents list follows the page.
  const [current, setCurrent] = useState('')
  useEffect(() => {
    if (!page) return
    const onScroll = () => {
      let at = page.sections[0]?.id ?? ''
      for (const s of page.sections) { const el = document.getElementById(`syn-${s.id}`); if (el && el.getBoundingClientRect().top <= 140) at = s.id }
      setCurrent(at)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, true)
    return () => window.removeEventListener('scroll', onScroll, true)
  }, [page])

  // Where the synth sits on top of the text (a narrow window), the bar with Contents pins under it: the dock's
  // height is told to the styles.
  const loaded = !!manual
  useEffect(() => {
    const dock = dockRef.current
    if (!dock) return
    const tell = () => document.documentElement.style.setProperty('--syn-dock-h', `${dock.offsetHeight}px`)
    tell()
    const ro = new ResizeObserver(tell)
    ro.observe(dock)
    return () => { ro.disconnect(); document.documentElement.style.removeProperty('--syn-dock-h') }
  }, [loaded])

  const ctx = useMemo<TextCtx>(() => ({ points, pointed, point, bring, go, concepts, concept: conceptKey, explain, hint }), [points, pointed, bring, go, concepts, conceptKey, explain])
  const light = skin.skin.name === 'Light'
  useEffect(() => {
    document.documentElement.classList.toggle('syn-light', light)
    return () => document.documentElement.classList.remove('syn-light')
  }, [light])
  if (!manual || !page) return <div className="syn"><p className="syn-note" style={{ padding: 24 }}>{loadError || 'Loading the manual…'}</p></div>

  const parts: [string, Page[]][] = []
  for (const p of manual.pages) { const last = parts[parts.length - 1]; if (last?.[0] === p.part) last[1].push(p); else parts.push([p.part, [p]]) }
  const index = manual.pages.indexOf(page), prev = manual.pages[index - 1], next = manual.pages[index + 1]
  // The concepts by group, the groups in the order their first concept is listed in.
  const conceptGroups: [string, Concept[]][] = []
  for (const c of Object.values(concepts)) { const g = conceptGroups.find(([name]) => name === c.group); if (g) g[1].push(c); else conceptGroups.push([c.group, [c]]) }
  const brand = <a className="syn-brand" href="./" onClick={(e) => { e.preventDefault(); go(manual.pages[0].slug) }}>{APP_NAME}<span>Manual <i>{manual.version ?? MANUAL_VERSION}</i></span></a>
  const soundText = { off: 'Sound starts with your first click or key press.', loading: 'Starting the engine…', on: '', error: `The engine couldn’t start: ${soundError ?? 'unknown error'}` }[sound]

  const exercise = (at: TurnAt) => {
    const { id, turn: t } = at
    const mine = trying === id, shown = watching === id
    const all = t.steps.every((step) => done.has(`${id}:${step.key}`))
    return (
      <div key={id} className={`syn-ex${mine ? ' on' : ''}`} data-ex={id}>
        <div className="syn-ex-head"><b>Your turn</b><span>{t.label}</span></div>
        <ol className="syn-steps">
          {t.steps.map((step) => {
            const ticked = done.has(`${id}:${step.key}`)
            return (
              <li key={step.key} className={ticked ? 'done' : ''}>
                <span className="syn-tick" aria-label={ticked ? 'Done' : 'Not done yet'}><Icon d={ticked ? I.check : I.circle} size={15} /></span>
                <div><Md text={step.text} inline />{step.about ? <span className="syn-about"><Md text={step.about} inline /></span> : null}</div>
              </li>
            )
          })}
        </ol>
        {all ? <p className="syn-ex-done" role="status"><Icon d={I.check} size={16} /><span><b>Done.</b> {t.done}</span></p> : null}
        <div className="syn-ex-actions">
          <button type="button" className={`syn-btn${mine || shown ? '' : ' go'}`} onClick={() => tryIt(at)}>{mine ? 'Start again' : 'Try it yourself'}</button>
          <button type="button" className={`syn-btn${shown ? ' on' : ''}`} onClick={() => { if (shown) stopWatching(); else void watch(at) }}>
            <Icon d={I.pointer} size={13} />{shown ? 'Stop' : 'Watch it done'}
          </button>
          <span className="syn-ex-hint">{shown ? 'Watching. Esc stops.' : mine && !all ? 'The synth is at the starting point. Each step ticks as you do it.' : ''}</span>
        </div>
      </div>
    )
  }

  const caption = pointedEntry
    ? <><b>{pointedEntry.label}</b>{ring ? pointedEntry.blurb : pointed?.from === 'text' ? 'isn’t on screen right now. Click its name to show it.' : pointedEntry.blurb}</>
    : hinted && concepts[hinted] ? <><b>{concepts[hinted].title}</b>{concepts[hinted].short} <i>Click to read more.</i></>
    : asking ? 'Point at a part of the synth to see what it is. Click it to read about it.'
    : soundText || 'Point at a highlighted name in the text to see that part of the synth.'

  return (
    <Ctx.Provider value={ctx}>
      <div className="syn">
        <nav className={`syn-rail${contents ? ' open' : ''}`} aria-label="Manual contents">
          <button type="button" className="syn-btn syn-rail-close" aria-label="Close the contents" onClick={() => setContents(false)}><Icon d={I.close} />Close</button>
          {brand}
          {parts.map(([part, pages]) => (
            <div key={part}>
              <div className="syn-part">{part}</div>
              {pages.map((p) => (
                <div key={p.slug}>
                  <a className={`syn-page${p === page ? ' on' : ''}`} href={`?page=${p.slug}`} onClick={(e) => { e.preventDefault(); go(p.slug) }}>{p.title}</a>
                  {p === page ? p.sections.map((s) => (
                    <a key={s.id} className={`syn-sec-link${current === s.id ? ' on' : ''}`} href={`#${s.id}`} onClick={(e) => { e.preventDefault(); go(p.slug, s.id) }}>{s.title}</a>
                  )) : null}
                </div>
              ))}
            </div>
          ))}
        </nav>

        <div className="syn-read">
          <header className="syn-top">
            <button type="button" className="syn-btn" aria-expanded={contents} onClick={() => setContents(true)}><Icon d={I.list} />Contents</button>
            {brand}
          </header>
          <article className="syn-text" key={page.slug}>
            <div className="syn-kicker">{page.part}</div>
            <h1>{page.title}</h1>
            <div className="syn-lede"><Md text={page.lede || page.summary} /></div>
            {page.sections.map((s) => (
              <section key={s.id} id={`syn-${s.id}`} className={`syn-sec${flash === s.id ? ' flash' : ''}`}>
                <h2>{s.title}</h2>
                {s.segments.map((g, i) => ('md' in g ? <Md key={i} text={g.md} /> : 'fig' in g ? <Figure key={i} fig={g.fig} /> : exercise({ id: `${page.slug}/${s.id}/${i}`, turn: g.turn })))}
              </section>
            ))}
            <nav className="syn-prevnext" aria-label="Previous and next page">
              {prev ? <a href={`?page=${prev.slug}`} onClick={(e) => { e.preventDefault(); go(prev.slug) }}><Icon d={I.left} size={15} /><span><i>Previous</i>{prev.title}</span></a> : <span />}
              {next ? <a className="next" href={`?page=${next.slug}`} onClick={(e) => { e.preventDefault(); go(next.slug) }}><span><i>Next</i>{next.title}</span><Icon d={I.right} size={15} /></a> : <span />}
            </nav>
            <p className="syn-credit">
              {APP_NAME} runs the synthesis engine from <a href="https://github.com/mtytel/vital" target="_blank" rel="noreferrer">Vital</a>’s
              open-source code (version 1.0.6), compiled for the browser. It is free software under the GNU GPL v3
              (<a href="https://github.com/danielrdehaan/web-wavetable-synth" target="_blank" rel="noreferrer">source</a>),
              and is not made by or affiliated with Vital Audio. Manual version {manual.version ?? MANUAL_VERSION}.
            </p>
          </article>
        </div>

        <div ref={dockRef} className={`syn-dock${asking ? ' asking' : ''}${full ? ' full' : ''}${concept || browsing ? ' explaining' : ''}`}>
          <div className="syn-window" style={{ '--syn-aspect': ASPECT } as CSSProperties}>
            <VitalBody />
            {watching ? <div className="syn-watch" role="presentation" title="Click to stop" onClick={stopWatching} /> : null}
            {asking ? (
              <div className="syn-ask" role="presentation"
                onPointerMove={(e) => { const hit = entryAt(e.clientX, e.clientY); point((was) => (hit ? (was?.key === hit.key && was.from === 'synth' ? was : { key: hit.key, from: 'synth' }) : null)) }}
                onPointerLeave={() => point(null)}
                onClick={(e) => { const hit = entryAt(e.clientX, e.clientY); if (hit) goToEntry(hit) }} />
            ) : null}
          </div>
          <div className="syn-transport">
            <button type="button" className={`syn-btn syn-play${playing ? ' on' : ''}`} onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
              <Icon d={playing ? I.stop : I.play} size={12} fill />{playing ? 'Stop' : 'Play'}
            </button>
            <select className="syn-select" aria-label="What Play plays" value={phrase} onChange={(e) => setPhrase(e.target.value as Phrase)}>
              {PHRASES.map((p) => <option key={p} value={p}>{PHRASE_DEFS[p].name}</option>)}
            </select>
            <span className="syn-midi"><MidiInput /></span>
            <span className="syn-gap" />
            <select className="syn-select" aria-label="Theme" value={skin.chosen} onChange={(e) => skin.choose(e.target.value)}>
              {skin.names.map((n) => <option key={n} value={n}>{n === 'Default' ? 'Classic' : n} theme</option>)}
            </select>
            <button type="button" className={`syn-btn${asking ? ' on' : ''}`} aria-pressed={asking} onClick={() => { setAsking((x) => !x); point(null) }}>
              <Icon d={I.help} />{asking ? 'Point at a part' : 'What’s this?'}
            </button>
            <button type="button" className="syn-btn" aria-pressed={full} title={full ? 'Back to the manual (Esc)' : 'The synth over the whole page'} onClick={() => setFull((f) => !f)}>
              <Icon d={full ? I.collapse : I.expand} />{full ? 'Back to the manual' : 'Full window'}
            </button>
          </div>
          <p className="syn-caption" role="status">{caption}</p>
          {full ? null : concept && !browsing ? (
            <aside ref={conceptBox} className="syn-concept" aria-label={`Concept: ${concept.title}`}>
              <header className="syn-concept-head">
                {trail.length > 1 ? <button type="button" className="syn-btn" onClick={() => setTrail((t) => t.slice(0, -1))}><Icon d={I.left} />Back</button> : null}
                <span className="syn-kicker">Concept · {concept.group}</span>
                <span className="syn-gap" />
                <button type="button" className="syn-btn" onClick={() => setBrowsing(true)}><Icon d={I.list} />All concepts</button>
                <button type="button" className="syn-btn" aria-label="Close the concept" onClick={() => setTrail([])}><Icon d={I.close} /></button>
              </header>
              <h2>{concept.title}</h2>
              <p className="syn-concept-short">{concept.short}</p>
              {concept.segments.map((g, i) => ('md' in g ? <Md key={i} text={g.md} /> : 'fig' in g ? <Figure key={i} fig={g.fig} /> : exercise({ id: `concept/${concept.key}/${i}`, turn: g.turn })))}
              {concept.see.length || concept.page ? (
                <p className="syn-concept-more">
                  {concept.see.length ? <>Related: {concept.see.filter((k) => concepts[k]).map((k) => <button key={k} type="button" className="syn-chip" onClick={() => explain(k)}>{concepts[k].title}</button>)}</> : null}
                  {concept.page && manual.pages.some((p) => p.slug === concept.page) ? (
                    <a className="syn-xref" href={`?page=${concept.page}`} onClick={(e) => { e.preventDefault(); go(concept.page!) }}>On the synth: {manual.pages.find((p) => p.slug === concept.page)!.title}</a>
                  ) : null}
                </p>
              ) : null}
            </aside>
          ) : browsing ? (
            <aside ref={conceptBox} className="syn-concept" aria-label="All concepts">
              <header className="syn-concept-head">
                <span className="syn-kicker">Concepts</span>
                <span className="syn-gap" />
                <button type="button" className="syn-btn" aria-label="Close the list" onClick={() => setBrowsing(false)}><Icon d={I.close} /></button>
              </header>
              {conceptGroups.map(([group, list]) => (
                <div key={group} className="syn-concept-group">
                  <h3>{group}</h3>
                  <p>{list.map((c) => <button key={c.key} type="button" className="syn-chip" title={c.short} onClick={() => explain(c.key)}>{c.title}</button>)}</p>
                </div>
              ))}
            </aside>
          ) : conceptGroups.length ? (
            <p className="syn-concept-invite">
              New to synthesis? A <span className="syn-idea">dotted word</span> in the text is an idea explained here, under the synth. Click one to read about it.
              <button type="button" className="syn-btn" onClick={() => setBrowsing(true)}><Icon d={I.list} />All concepts</button>
            </p>
          ) : null}
        </div>

        {ring ? (
          <div className="syn-ring" style={{ left: ring.left - 4, top: ring.top - 4, width: ring.width + 8, height: ring.height + 8 }} aria-hidden="true">
            {pointed?.from === 'synth' && pointedEntry ? (
              <div className="syn-tip" style={tipPlace(ring)}><b>{pointedEntry.label}</b>{pointedEntry.blurb}<i>Click to read about it</i></div>
            ) : null}
          </div>
        ) : null}
        {cursor ? (
          <div className={`syn-cursor${cursor.down ? ' down' : ''}${cursor.dragging ? ' dragging' : ''}${cursor.carry ? ' carry' : ''}${cursor.finished ? ' finished' : ''}`} style={{ left: cursor.x, top: cursor.y }} aria-hidden="true">
            <Icon d={I.pointer} size={26} fill />
            <div className="syn-say">{cursor.finished ? <><Icon d={I.check} size={18} /><span><b>All done</b>{cursor.say}</span></> : cursor.say}</div>
          </div>
        ) : null}
        <div className="syn-live" role="status" aria-live="polite">{cursor?.say ?? ''}</div>
      </div>
    </Ctx.Provider>
  )
}
