// The synth manual's page format (Manual.tsx draws it): one Markdown file per page, parsed here into what the
// page shows. Pure: no DOM, no React, so the build (tools/manual-build.mjs) reads pages the way the reader's
// browser does.
//
// A page is ordinary Markdown with three kinds of fenced JSON block and two kinds of link:
//
//   ```syn-page     once, anywhere: {"slug", "part", "order", "summary", "show"?}. The title is the frontmatter's
//                   `title`. `show` is interface state the synth takes when the page opens (which page tab or
//                   modulator tab is in front), so the part the page is about is on screen.
//   ```syn-points   parts of the synth: {"<key>": {"label", "point", "blurb", "home"?, "show"?, "each"?}}. Every
//                   page's points make one index for the whole manual: any page may name any key, and
//                   "What's this?" on a part goes to its home: the page named by `home`, else the page defining
//                   it. `each: [1, 2, 3]` writes the entry once per number, with {n} (the number) and {i} (the
//                   number less one) filled in wherever they appear.
//   ```syn-turn     a "Your turn" exercise, drawn where it is written: {"label", "start"?, "plays"?,
//                   "steps": [{"key", "text", "about"?, "say", "check", "act", "ms"?}], "done"}.
//   [Cutoff](syn:filter-1-cutoff)      a part's name in the text: pointing at it rings the part on the synth.
//   [Filters](page:filters#drive)      another page of the manual (the #section is optional).
//   [oscillator](concept:oscillator)   an idea of synthesis the page doesn't stop to explain: a click opens its
//                                      explanation under the synth, beside the page.
//
// A concept is a Markdown file of its own, with one block in place of syn-page:
//
//   ```syn-concept  {"key", "short", "group", "see"?, "page"?}. The title is the frontmatter's `title`. `short` is
//                   one sentence (shown while its name is pointed at), `group` the heading it is listed under,
//                   `see` other concepts' keys, `page` the page of the manual where the synth's own part is
//                   explained. Its body is Markdown as a page's is (it may use all three kinds of link, and hold
//                   syn-turn exercises), without `## ` sections.
//
// The text before the first `## ` is the page's opening; each `## ` starts a section (the contents list shows
// them). A blockquote is drawn as a note; inline code as a key or something typed.

import { lintFig, type Fig } from './figures.ts'

/** Interface state that isn't a control's value (the store's `ui`): which page tab shows, which LFO tab. */
export type UiPatch = Record<string, unknown>

/** Where a part of the synth is: a control by its parameter id, a modulation source's button, a key of the
 *  on-screen keyboard, or anything else by CSS selector and/or its text. */
export type Point =
  | { param: string }
  | { source: string }
  | { note: number }
  | { css?: string; text?: string; nth?: number }

/** A part named in a step: a key of the manual's points index, or a point written out. */
export type PointRef = string | Point

export interface PointDef {
  label: string
  point: Point
  blurb: string
  /** The page that explains it, when that isn't the page defining it. */
  home?: string
  /** Interface state that brings the part on screen (the EFFECTS page, LFO 3's tab). Left out for a control
   *  whose id says where it is (Manual.tsx inferShow). */
  show?: UiPatch
  /** For a part that only exists while something is open (a menu's item): the press that opens it, a click
   *  or a right-click on another part. */
  open?: { click: PointRef } | { menu: PointRef }
}

export interface ModCheck {
  src?: string
  dst?: string
  /** The depth as a share of the destination's range, either direction (0…1). */
  minAmount?: number
  maxAmount?: number
  /** The depth in the destination's own units, either direction (40 semitones of cutoff). */
  minDepth?: number
  maxDepth?: number
  /** true: the depth is below zero; false: it is zero or above. */
  negative?: boolean
  bipolar?: boolean
  stereo?: boolean
  bypass?: boolean
}

/** What a step's check reads. Control values are in the engine's own units (the PARAMS table). */
export type Check =
  | { param: { id: string; min?: number; max?: number; equals?: number } }
  /** A control no longer where the exercise started (by at least `by`, in its units; default any change). */
  | { changed: string | { id: string; by?: number } }
  /** Some routing matches. */
  | { mod: ModCheck }
  /** How many routings there are. */
  | { mods: { count?: number; min?: number; max?: number } }
  /** A piece of interface state: `equals` a value, or `set` (true: there and not false / empty). */
  | { ui: { key: string; equals?: unknown; set?: boolean } }
  /** At least this many notes held. */
  | { held: number }
  /** A part is on screen (a menu is open, a page is in front). */
  | { showing: PointRef }
  | { all: Check[] }
  | { any: Check[] }
  | { not: Check }
  /** Each in turn: passes once every one has passed, in order, and the last still does. */
  | { then: Check[] }

export interface ModStart { src: string; dst: string; amount?: number; bipolar?: boolean; stereo?: boolean; bypass?: boolean }

/** Where an exercise starts: the init patch, then these values, routings and interface state. */
export interface Start {
  values?: Record<string, number>
  mods?: ModStart[]
  ui?: UiPatch
}

/** A change made directly for a `set` act (the cursor shows where; the change isn't a real gesture). */
export interface ManualSet {
  values?: Record<string, number>
  ui?: UiPatch
  /** Routings to add (or change, where the pair is already connected). */
  mods?: ModStart[]
  /** A routing to remove. */
  removeMod?: { src: string; dst: string }
}

/** What the walkthrough's cursor does for a step:
 *  `click` / `menu`: go to the part and press it (a real press, or a real right-click, on the synth's own
 *    element); `double: true` presses twice (a double-click resets a control);
 *  `pick`: press `from` (a selector's name), then press the item of the menu that opens whose text is `pick`;
 *  `drag`: go to the control and move its value a little at a time to `to` (the engine's units); `at` is where
 *    the cursor stays when that isn't the control itself;
 *  `connect`: carry a modulation source from its button to a control and drop it there, at `amount`;
 *  `depth`: move a routing's depth a little at a time to `to` (−1…1), the cursor on the control;
 *  `type`: press `at` so its value becomes a text field (`open`: how; `alt` is an Alt-click, the synth's own way),
 *    type the text and press Return;
 *  `notes`: hold these keys of the on-screen keyboard for `ms`;
 *  `set`: go to `at` (if given), press, and make the change directly. */
export type Act =
  | { click: PointRef; double?: boolean }
  | { menu: PointRef }
  | { pick: string; from: PointRef }
  | { drag: string; to: number; from?: number; at?: PointRef }
  | { connect: { src: string; dst: string; amount?: number; bipolar?: boolean } }
  | { depth: { src: string; dst: string }; to: number }
  | { type: string; at: PointRef; open?: 'alt' | 'click' | 'dblclick' | 'none'; enter?: boolean }
  | { notes: number[]; ms?: number }
  | { set: ManualSet; at?: PointRef }

export interface Step {
  key: string
  /** What to do, as inline Markdown (it may name parts with syn: links). */
  text: string
  /** Why, or what to notice (inline Markdown). */
  about?: string
  /** The cursor's caption while it does the step (plain text). */
  say: string
  check: Check
  /** How long the check must hold before the step ticks (ms; default 600, and 0 for a `ui`, `held` or `showing` check). */
  ms?: number
  act: Act
}

/** What the Play button plays: one held note, a held chord, slow repeated notes, an arpeggio or a bass line. */
export type Phrase = 'note' | 'chord' | 'notes' | 'arp' | 'bass'
export const PHRASES: Phrase[] = ['note', 'chord', 'notes', 'arp', 'bass']

export interface Turn {
  label: string
  start?: Start
  /** What Play plays during the exercise (the reader can change it). */
  plays?: Phrase
  steps: Step[]
  /** The confirmation once every step is ticked (plain text). */
  done: string
}

export type Segment = { md: string } | { turn: Turn } | { fig: Fig }
export interface Section { id: string; title: string; segments: Segment[] }

export interface Page {
  slug: string
  title: string
  part: string
  order: number
  summary: string
  /** The opening, before the first section (Markdown). */
  lede: string
  sections: Section[]
  /** The parts this page defines. */
  points: Record<string, PointDef>
  show?: UiPatch
}

/** An idea of synthesis explained apart from the pages (a `concept:` link opens it under the synth). */
export interface Concept {
  key: string
  title: string
  /** One sentence. */
  short: string
  /** The heading it is listed under. */
  group: string
  /** Other concepts worth reading next. */
  see: string[]
  /** The page of the manual where the synth's own part is explained. */
  page?: string
  segments: Segment[]
}

/** A point of the manual's index: where it is on the synth, and where the manual explains it. */
export interface IndexEntry extends PointDef { key: string; page: string; section: string | null }

export interface Manual {
  /** The manual's version as built (version.ts). */
  version?: string
  /** In reading order. */
  pages: Page[]
  points: Record<string, IndexEntry>
  concepts: Record<string, Concept>
}

const FENCE = /^```(syn-page|syn-points|syn-turn|syn-concept|syn-fig)[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm
const TERM = /\]\(syn:([a-z0-9-]+)\)/g
const CONCEPT_LINK = /\]\(concept:([a-z0-9-]+)\)/g
const PAGE_LINK = /\]\(page:([a-z0-9-]+)(?:#([a-z0-9-]+))?\)/g

/** A heading as a section id: lowercase words joined by hyphens. */
export const sectionId = (title: string): string =>
  title.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

function frontmatterOf(src: string): { title: string | null; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src)
  if (!m) return { title: null, body: src }
  const t = /^title:\s*(.+)$/m.exec(m[1])
  return { title: t ? t[1].trim().replace(/^["']|["']$/g, '') : null, body: src.slice(m[0].length) }
}

/** A body's Markdown and exercises, in order. */
function segmentsOf(md: string, where: string): Segment[] {
  const out: Segment[] = []
  let last = 0
  const push = (text: string) => { if (text.trim()) out.push({ md: text.trim() }) }
  for (const m of md.matchAll(FENCE)) {
    if (m[1] !== 'syn-turn' && m[1] !== 'syn-fig') continue
    push(md.slice(last, m.index))
    let json: unknown
    try { json = JSON.parse(m[2]) } catch (e) { throw new Error(`${where}: a ${m[1]} block isn't valid JSON (${e instanceof Error ? e.message : String(e)})`) }
    out.push(m[1] === 'syn-turn' ? { turn: json as Turn } : { fig: json as Fig })
    last = m.index + m[0].length
  }
  push(md.slice(last))
  return out
}

/** `{n}` and `{i}` filled in through a value: a string that is only the placeholder becomes the number. */
function fill<T>(value: T, n: number): T {
  if (typeof value === 'string') {
    if (value === '{n}') return n as T
    if (value === '{i}') return (n - 1) as T
    return value.replaceAll('{n}', String(n)).replaceAll('{i}', String(n - 1)) as T
  }
  if (Array.isArray(value)) return value.map((x) => fill(x as unknown, n)) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, fill(x as unknown, n)])) as T
  return value
}

/** A points block's entries, each `each` entry written out once per number. */
function expandPoints(json: Record<string, PointDef & { each?: number[] }>, where: string): Record<string, PointDef> {
  const out: Record<string, PointDef> = {}
  for (const [key, raw] of Object.entries(json)) {
    const { each, ...def } = raw
    if (!each) { out[key] = def; continue }
    if (!key.includes('{n}')) throw new Error(`${where}: point "${key}" has "each" but no {n} in its key`)
    for (const n of each) out[key.replaceAll('{n}', String(n))] = fill(def, n)
  }
  return out
}

/** One page from its Markdown. Throws (naming `where`) on a block that isn't JSON or a page with no syn-page block. */
export function parsePage(src: string, where = 'page'): Page {
  const { title, body } = frontmatterOf(src.replace(/\r\n/g, '\n'))
  let config: Partial<Page> | null = null
  const points: Record<string, PointDef> = {}
  for (const m of body.matchAll(FENCE)) {
    if (m[1] === 'syn-turn' || m[1] === 'syn-fig') continue
    let json: unknown
    try { json = JSON.parse(m[2]) } catch (e) { throw new Error(`${where}: a ${m[1]} block isn't valid JSON (${e instanceof Error ? e.message : String(e)})`) }
    if (m[1] === 'syn-page') config = json as Partial<Page>
    else Object.assign(points, expandPoints(json as Record<string, PointDef & { each?: number[] }>, where))
  }
  if (!config?.slug) throw new Error(`${where}: no syn-page block with a slug`)
  // The page and points blocks are settings, not text: taken out before the text is split into sections.
  const text = body.replace(FENCE, (all, kind: string) => (kind === 'syn-turn' || kind === 'syn-fig' ? all : ''))
  const parts = text.split(/^## +(.+)$/m)
  const sections: Section[] = []
  for (let i = 1; i < parts.length; i += 2) {
    const heading = parts[i].trim()
    sections.push({ id: sectionId(heading), title: heading, segments: segmentsOf(parts[i + 1] ?? '', `${where} § ${heading}`) })
  }
  return {
    slug: config.slug, title: title ?? config.title ?? config.slug, part: config.part ?? '', order: config.order ?? 0,
    summary: config.summary ?? '', lede: parts[0].replace(/^# .+$/m, '').trim(), sections, points,
    ...(config.show ? { show: config.show } : {}),
  }
}

/** Whether a file is a concept (it has a syn-concept block) and not a page. */
export const isConcept = (src: string): boolean => /^```syn-concept[ \t]*$/m.test(src)

/** One concept from its Markdown. Throws (naming `where`) on a block that isn't JSON or a missing key. */
export function parseConcept(src: string, where = 'concept'): Concept {
  const { title, body } = frontmatterOf(src.replace(/\r\n/g, '\n'))
  let config: Partial<Concept> | null = null
  for (const m of body.matchAll(FENCE)) {
    if (m[1] !== 'syn-concept') continue
    try { config = JSON.parse(m[2]) as Partial<Concept> } catch (e) { throw new Error(`${where}: its syn-concept block isn't valid JSON (${e instanceof Error ? e.message : String(e)})`) }
  }
  if (!config?.key) throw new Error(`${where}: no syn-concept block with a key`)
  const text = body.replace(FENCE, (all, kind: string) => (kind === 'syn-turn' || kind === 'syn-fig' ? all : '')).replace(/^# .+$/m, '')
  return {
    key: config.key, title: title ?? config.title ?? config.key, short: config.short ?? '', group: config.group ?? '',
    see: config.see ?? [], ...(config.page ? { page: config.page } : {}), segments: segmentsOf(text, where),
  }
}

const textsOf = (s: Section): string[] => s.segments.flatMap((g) => ('md' in g ? [g.md] : 'turn' in g ? g.turn.steps.flatMap((t) => [t.text, t.about ?? '']) : []))

/** The pages in reading order with the whole manual's points index. A point's page is its `home` (when that
 *  page exists), else the page defining it; its section is the first of that page's sections to name it. */
export function buildManual(pages: Page[], concepts: Concept[] = []): Manual {
  const sorted = [...pages].sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
  const points: Record<string, IndexEntry> = {}
  for (const p of sorted) {
    for (const [key, def] of Object.entries(p.points)) {
      if (points[key]) continue
      const home = sorted.find((x) => x.slug === def.home) ?? p
      const section = home.sections.find((s) => textsOf(s).some((t) => t.includes(`](syn:${key})`)))
      points[key] = { ...def, key, page: home.slug, section: section?.id ?? null }
    }
  }
  const byKey: Record<string, Concept> = {}
  for (const c of [...concepts].sort((a, b) => a.title.localeCompare(b.title))) if (!byKey[c.key]) byKey[c.key] = c
  return { pages: sorted, points, concepts: byKey }
}

/** The parts an act names. */
export const refsOfAct = (a: Act): PointRef[] =>
  'click' in a ? [a.click] : 'menu' in a ? [a.menu] : 'pick' in a ? [a.from] : 'type' in a ? [a.at] : ('drag' in a || 'set' in a) && a.at != null ? [a.at] : []

/** Every control id and routing end a check reads, through `all`, `any`, `not` and `then`. */
function idsOfCheck(c: Check): { params: string[]; sources: string[]; showing: PointRef[] } {
  const out = { params: [] as string[], sources: [] as string[], showing: [] as PointRef[] }
  const walk = (x: Check) => {
    if ('param' in x) out.params.push(x.param.id)
    else if ('changed' in x) out.params.push(typeof x.changed === 'string' ? x.changed : x.changed.id)
    else if ('mod' in x) { if (x.mod.dst) out.params.push(x.mod.dst); if (x.mod.src) out.sources.push(x.mod.src) }
    else if ('showing' in x) out.showing.push(x.showing)
    else if ('all' in x) x.all.forEach(walk)
    else if ('any' in x) x.any.forEach(walk)
    else if ('then' in x) x.then.forEach(walk)
    else if ('not' in x) walk(x.not)
  }
  walk(c)
  return out
}

const CHECK_KINDS = ['param', 'changed', 'mod', 'mods', 'ui', 'held', 'showing', 'all', 'any', 'not', 'then']
const ACT_KINDS = ['click', 'menu', 'pick', 'drag', 'connect', 'depth', 'type', 'notes', 'set']

/** What the lint needs to know about the synth: its control ids (with ranges), its modulation sources, the
 *  controls a modulation can reach, and whether a check already passes on an exercise's start. */
export interface LintFacts {
  params: Record<string, { min: number; max: number }>
  sources: string[]
  modulatable: (id: string) => boolean
  passesAtStart?: (turn: Turn, step: Step) => boolean
}

/**
 * What's wrong with a manual, as sentences (empty: nothing). Checked: unique slugs and section ids; a point
 * defined on one page only, with a label, a point, a blurb and a home that exists; every syn: link and every
 * point a step names by key in the index; every page: link naming a page (and section) that exists; each
 * exercise with a label, a done line and steps with unique keys, a caption, a check and an act of a known
 * kind; and, with `facts`, every control id and modulation source a point, start, check or act names being
 * one the synth has, values inside their ranges, and no step whose check already passes at the start.
 */
export function lintManual(manual: Manual, facts?: LintFacts): string[] {
  const out: string[] = []
  const slugs = new Map<string, Page>()
  const owner = new Map<string, string>()
  const isParam = (id: string) => !facts || id in facts.params
  const isSource = (id: string) => !facts || facts.sources.includes(id)
  const inRange = (id: string, v: number) => !facts || !(id in facts.params) || (v >= facts.params[id].min - 1e-9 && v <= facts.params[id].max + 1e-9)
  const pointOk = (pt: Point, where: string) => {
    if ('param' in pt && !isParam(pt.param)) out.push(`${where}: "${pt.param}" isn't a control of the synth`)
    if ('source' in pt && !isSource(pt.source)) out.push(`${where}: "${pt.source}" isn't a modulation source`)
    if (!('param' in pt) && !('source' in pt) && !('note' in pt) && !pt.css && !pt.text) out.push(`${where}: a point needs param, source, note, css or text`)
  }
  for (const p of manual.pages) {
    if (slugs.has(p.slug)) out.push(`${p.slug}: two pages have this slug`)
    slugs.set(p.slug, p)
    if (!p.part) out.push(`${p.slug}: no part in its syn-page block`)
    if (!p.summary) out.push(`${p.slug}: no summary in its syn-page block`)
    for (const [key, def] of Object.entries(p.points)) {
      if (owner.has(key)) out.push(`${p.slug}: point "${key}" is already defined on ${owner.get(key)}`)
      else owner.set(key, p.slug)
      if (!/^[a-z0-9-]+$/.test(key)) out.push(`${p.slug}: point key "${key}" must be lowercase letters, digits and hyphens`)
      if (!def.label || def.point == null || !def.blurb) { out.push(`${p.slug}: point "${key}" needs a label, a point and a blurb`); continue }
      pointOk(def.point, `${p.slug}: point "${key}"`)
      if (def.home && !manual.pages.some((x) => x.slug === def.home)) out.push(`${p.slug}: point "${key}" has home "${def.home}", which isn't a page`)
    }
  }
  const refOk = (ref: PointRef, where: string, what: string) => {
    if (typeof ref === 'string') { if (!owner.has(ref)) out.push(`${where}: its ${what} names "${ref}", which isn't a point any page defines`) }
    else pointOk(ref, `${where}: its ${what}`)
  }
  const valuesOk = (values: Record<string, number> | undefined, where: string) => {
    for (const [id, v] of Object.entries(values ?? {})) {
      if (!isParam(id)) out.push(`${where}: "${id}" isn't a control of the synth`)
      else if (typeof v !== 'number' || !inRange(id, v)) out.push(`${where}: ${id} = ${String(v)} is outside the control's range`)
    }
  }
  const modsOk = (mods: { src: string; dst: string }[] | undefined, where: string) => {
    for (const m of mods ?? []) {
      if (!isSource(m.src)) out.push(`${where}: "${m.src}" isn't a modulation source`)
      if (!isParam(m.dst)) out.push(`${where}: "${m.dst}" isn't a control of the synth`)
      else if (facts && !facts.modulatable(m.dst)) out.push(`${where}: "${m.dst}" can't be modulated`)
    }
  }
  const scan = (text: string, where: string) => {
    for (const m of text.matchAll(TERM)) if (!owner.has(m[1])) out.push(`${where}: syn:${m[1]} isn't a point any page defines`)
    for (const m of text.matchAll(CONCEPT_LINK)) if (!manual.concepts?.[m[1]]) out.push(`${where}: concept:${m[1]} isn't a concept`)
    for (const m of text.matchAll(PAGE_LINK)) {
      const to = slugs.get(m[1])
      if (!to) out.push(`${where}: page:${m[1]} isn't a page`)
      else if (m[2] && !to.sections.some((s) => s.id === m[2])) out.push(`${where}: page:${m[1]}#${m[2]} isn't a section of that page`)
    }
  }
  const lintTurn = (t: Turn, where: string) => {
    if (!t.label || !t.done) out.push(`${where}: an exercise needs a label and a done line`)
    if (t.plays && !PHRASES.includes(t.plays)) out.push(`${where}: an exercise's "plays" must be one of ${PHRASES.join(', ')}`)
    valuesOk(t.start?.values, `${where}, start`)
    modsOk(t.start?.mods, `${where}, start`)
    if (!t.steps?.length) { out.push(`${where}: an exercise with no steps`); return }
    const keys = new Set<string>()
    for (const step of t.steps) {
      const at = `${where}, step "${step.key}"`
      if (!step.key || keys.has(step.key)) out.push(`${at}: step keys must be given and unique within the exercise`)
      keys.add(step.key)
      if (!step.text || !step.say || !step.check || !step.act) { out.push(`${at}: a step needs text, say, check and act`); continue }
      scan(step.text, at)
      if (step.about) scan(step.about, at)
      const a = step.act
      const actKind = ACT_KINDS.find((k) => k in a)
      if (!actKind) { out.push(`${at}: its act must be one of ${ACT_KINDS.join(', ')}`); continue }
      if (!CHECK_KINDS.some((k) => k in step.check)) { out.push(`${at}: its check must be one of ${CHECK_KINDS.join(', ')}`); continue }
      for (const ref of refsOfAct(a)) refOk(ref, at, 'act')
      if ('drag' in a) valuesOk({ [a.drag]: a.to }, `${at}, act`)
      if ('connect' in a) modsOk([a.connect], `${at}, act`)
      if ('depth' in a) { modsOk([a.depth], `${at}, act`); if (!(Math.abs(a.to) <= 1)) out.push(`${at}: a depth goes from -1 to 1`) }
      if ('type' in a && (typeof a.type !== 'string' || !a.type)) out.push(`${at}: its act types nothing (give "type" some text)`)
      if ('pick' in a && !a.pick) out.push(`${at}: its act picks nothing (give "pick" the menu item's text)`)
      if ('notes' in a && !(Array.isArray(a.notes) && a.notes.length && a.notes.every((n) => Number.isInteger(n) && n >= 0 && n < 128))) out.push(`${at}: "notes" must be MIDI note numbers`)
      if ('set' in a) { valuesOk(a.set.values, `${at}, act`); modsOk(a.set.mods, `${at}, act`); if (a.set.removeMod) modsOk([a.set.removeMod], `${at}, act`) }
      const read = idsOfCheck(step.check)
      for (const id of read.params) if (!isParam(id)) out.push(`${at}: its check reads "${id}", which isn't a control of the synth`)
      for (const id of read.sources) if (!isSource(id)) out.push(`${at}: its check reads "${id}", which isn't a modulation source`)
      for (const ref of read.showing) refOk(ref, at, 'check')
      if (facts?.passesAtStart?.(t, step)) out.push(`${at}: its check already passes on the exercise's start`)
    }
  }
  for (const p of manual.pages) {
    const ids = new Set<string>()
    scan(p.lede, `${p.slug} (opening)`)
    for (const s of p.sections) {
      const where = `${p.slug} § ${s.title}`
      if (ids.has(s.id)) out.push(`${where}: two sections have this heading`)
      ids.add(s.id)
      for (const g of s.segments) { if ('md' in g) scan(g.md, where); else if ('turn' in g) lintTurn(g.turn, where); else out.push(...lintFig(g.fig, where)) }
    }
  }
  for (const c of Object.values(manual.concepts ?? {})) {
    const where = `concept ${c.key}`
    if (!/^[a-z0-9-]+$/.test(c.key)) out.push(`${where}: a concept's key must be lowercase letters, digits and hyphens`)
    if (!c.short) out.push(`${where}: no "short" (one sentence) in its syn-concept block`)
    if (!c.group) out.push(`${where}: no "group" in its syn-concept block`)
    for (const k of c.see) if (!manual.concepts[k]) out.push(`${where}: sees "${k}", which isn't a concept`)
    if (c.page && !slugs.has(c.page)) out.push(`${where}: its page "${c.page}" isn't a page`)
    if (!c.segments.length) out.push(`${where}: no text`)
    for (const g of c.segments) { if ('md' in g) scan(g.md, where); else if ('turn' in g) lintTurn(g.turn, where); else out.push(...lintFig(g.fig, where)) }
    if (c.segments.filter((g) => 'turn' in g).length > 1) out.push(`${where}: more than one exercise`)
    if (!c.segments.some((g) => !('md' in g))) out.push(`${where}: nothing shown (it needs a figure or an exercise)`)
  }
  return out
}
