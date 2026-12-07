// A concept's figures (the `syn-fig` blocks of format.ts; Figure.tsx draws them): what a figure may say, the
// wave shapes they share, and the lint that checks one. Pure, so the build reads figures as the page does.

export type Shape = 'sine' | 'triangle' | 'square' | 'saw' | 'pulse' | 'noise'
export const SHAPES: Shape[] = ['sine', 'triangle', 'square', 'saw', 'pulse', 'noise']

/** One wave: a named shape, or the strengths of its harmonics (1, 2, 3…). */
export interface WaveSpec { shape?: Shape; harmonics?: number[]; cycles?: number; amp?: number; phase?: number; width?: number; label?: string }
export type FilterType = 'low-pass' | 'high-pass' | 'band-pass' | 'notch' | 'comb'
export const FILTER_TYPES: FilterType[] = ['low-pass', 'high-pass', 'band-pass', 'notch', 'comb']
export const SOURCE_SHAPES = [...SHAPES, 'random', 'steps', 'envelope']

export interface Slider { set: string; label: string; min: number; max: number; step?: number }
interface Common { caption?: string; sliders?: Slider[] }

export type Fig = Common & (
  | { fig: 'wave'; waves: WaveSpec[]; mark?: 'cycle' | 'amplitude'; sum?: boolean; overlay?: boolean; trace?: boolean }
  | { fig: 'spectrum'; shape?: Shape; harmonics?: number[]; width?: number; count?: number; wave?: boolean; filter?: { type: FilterType; cutoff: number; resonance?: number; slope?: number } }
  | { fig: 'filter'; type: FilterType; cutoff?: number; resonance?: number; slope?: number }
  | { fig: 'envelope'; delay?: number; attack?: number; hold?: number; decay?: number; sustain?: number; release?: number; held?: number }
  | { fig: 'motion'; source: { shape?: string; cycles?: number }; center?: number; depth?: number; bipolar?: boolean; target?: string }
  | { fig: 'table'; frames: (Shape | { harmonics: number[] })[]; position?: number }
  | { fig: 'keys'; from: number; to: number; mark?: { note: number; label?: string }[]; span?: { from: number; to: number; label: string } }
  | { fig: 'chain'; boxes: (string | string[])[]; mods?: { from: string; to: string }[] }
  | { fig: 'curve'; x: string; y: string; lines: { points: [number, number][]; label?: string; dashed?: boolean }[]; marks?: { x?: number; y?: number; label: string }[]; steps?: boolean }
  | { fig: 'bars'; values: number[]; labels?: string[]; x?: string }
)
export const FIG_KINDS = ['wave', 'spectrum', 'filter', 'envelope', 'motion', 'table', 'keys', 'chain', 'curve', 'bars']

const noiseAt = (i: number) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 - 1 }

const peaks = new WeakMap<number[], number>()

/** A wave's height (−1…1) at `t` cycles. */
export function shapeAt(w: WaveSpec, t: number): number {
  const k = t - Math.floor(t)
  if (w.harmonics?.length) {
    const sum = (x: number) => w.harmonics!.reduce((v, a, i) => v + a * Math.sin(2 * Math.PI * (i + 1) * x), 0)
    // Scaled by its own highest point, so any stack of harmonics fills its lane.
    let peak = peaks.get(w.harmonics)
    if (peak == null) { peak = 1e-9; for (let i = 0; i < 256; i++) peak = Math.max(peak, Math.abs(sum(i / 256))); peaks.set(w.harmonics, peak) }
    return sum(k) / peak
  }
  switch (w.shape ?? 'sine') {
    case 'triangle': return k < 0.25 ? 4 * k : k < 0.75 ? 2 - 4 * k : 4 * k - 4
    case 'square': return k < 0.5 ? 1 : -1
    case 'pulse': return k < (w.width ?? 0.5) ? 1 : -1
    case 'saw': return 2 * k - 1
    case 'noise': return noiseAt(Math.floor(t * 90))
    default: return Math.sin(2 * Math.PI * k)
  }
}

/** The strengths of the first `count` harmonics of a shape (or the ones given), the strongest 1. */
export function harmonicsOf(w: { shape?: Shape; harmonics?: number[]; width?: number }, count: number): number[] {
  const raw = Array.from({ length: count }, (_, i) => {
    const n = i + 1
    if (w.harmonics) return Math.abs(w.harmonics[i] ?? 0)
    switch (w.shape ?? 'saw') {
      case 'sine': return n === 1 ? 1 : 0
      case 'triangle': return n % 2 ? 1 / (n * n) : 0
      case 'square': return n % 2 ? 1 / n : 0
      case 'pulse': return Math.abs(Math.sin(Math.PI * n * (w.width ?? 0.5))) / n
      case 'noise': return 0.45 + 0.5 * Math.abs(noiseAt(n * 7))
      default: return 1 / n
    }
  })
  const peak = Math.max(...raw, 1e-9)
  return raw.map((a) => a / peak)
}

/** A field of a figure by its path ("cutoff", "waves.0.cycles"). */
export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o != null && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj)
}
/** A copy of `obj` with the field at `path` set. */
export function setPath<T>(obj: T, path: string, value: number): T {
  const [head, ...rest] = path.split('.')
  const src = obj as unknown as Record<string, unknown>
  const copy = (Array.isArray(obj) ? [...(obj as unknown[])] : { ...src }) as Record<string, unknown>
  copy[head] = rest.length ? setPath(src[head] ?? {}, rest.join('.'), value) : value
  return copy as unknown as T
}

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const within = (v: unknown, lo: number, hi: number) => v == null || (num(v) && (v as number) >= lo && (v as number) <= hi)

/** What's wrong with a figure, as sentences (empty: nothing). */
export function lintFig(f: Fig, where: string): string[] {
  const out: string[] = []
  const bad = (msg: string) => out.push(`${where}: a ${String(f?.fig)} figure ${msg}`)
  if (!f || !FIG_KINDS.includes(f.fig)) return [`${where}: a figure's "fig" must be one of ${FIG_KINDS.join(', ')}`]
  const waveOk = (w: WaveSpec, what: string) => {
    if (!w || typeof w !== 'object') { bad(`has ${what} that isn't an object`); return }
    if (w.harmonics ? !(Array.isArray(w.harmonics) && w.harmonics.every(num)) : !SHAPES.includes(w.shape ?? 'sine')) bad(`has ${what} whose shape must be one of ${SHAPES.join(', ')}, or "harmonics": a list of numbers`)
    if (!within(w.cycles, 0.1, 64) || !within(w.amp, 0, 1) || !within(w.width, 0, 1) || (w.phase != null && !num(w.phase))) bad(`has ${what} with cycles, amp, width or phase out of range`)
  }
  switch (f.fig) {
    case 'wave':
      if (!Array.isArray(f.waves) || !f.waves.length) bad('needs "waves": a list with at least one wave'); else f.waves.forEach((w, i) => waveOk(w, `wave ${i + 1}`))
      if (f.mark != null && f.mark !== 'cycle' && f.mark !== 'amplitude') bad('has a "mark" that must be "cycle" or "amplitude"')
      break
    case 'spectrum':
      waveOk({ shape: f.shape ?? 'saw', harmonics: f.harmonics }, 'a sound')
      if (!within(f.count, 1, 64)) bad('has a "count" that must be 1 to 64')
      if (f.filter && (!FILTER_TYPES.includes(f.filter.type) || f.filter.type === 'comb' || !num(f.filter.cutoff))) bad('has a "filter" that needs a type (low-pass, high-pass, band-pass, notch) and a cutoff (a harmonic number)')
      break
    case 'filter':
      if (!FILTER_TYPES.includes(f.type)) bad(`needs "type": one of ${FILTER_TYPES.join(', ')}`)
      if (!within(f.cutoff, 0, 1) || !within(f.resonance, 0, 1) || (f.slope != null && f.slope !== 12 && f.slope !== 24)) bad('has cutoff or resonance outside 0…1, or a slope that isn\'t 12 or 24')
      break
    case 'envelope':
      for (const k of ['delay', 'attack', 'hold', 'decay', 'release', 'held'] as const) if (!within(f[k], 0, 100)) bad(`has a "${k}" that must be a number, 0 or more`)
      if (!within(f.sustain, 0, 1)) bad('has a "sustain" outside 0…1')
      break
    case 'motion':
      if (!f.source || !SOURCE_SHAPES.includes(f.source.shape ?? 'sine')) bad(`needs "source": {"shape": one of ${SOURCE_SHAPES.join(', ')}}`)
      if (!within(f.center, 0, 1) || !within(f.depth, -1, 1)) bad('has a center outside 0…1 or a depth outside −1…1')
      break
    case 'table':
      if (!Array.isArray(f.frames) || f.frames.length < 2) bad('needs "frames": a list of at least two shapes'); else f.frames.forEach((fr, i) => waveOk(typeof fr === 'string' ? { shape: fr } : fr, `frame ${i + 1}`))
      if (!within(f.position, 0, 1)) bad('has a "position" outside 0…1')
      break
    case 'keys':
      if (!num(f.from) || !num(f.to) || f.to <= f.from || f.to - f.from > 61) bad('needs "from" and "to" note numbers, at most five octaves apart')
      for (const m of f.mark ?? []) if (!num(m.note) || m.note < f.from || m.note > f.to) bad('marks a note outside from…to')
      if (f.span && (!num(f.span.from) || !num(f.span.to) || !f.span.label)) bad('has a "span" that needs from, to and a label')
      break
    case 'chain': {
      if (!Array.isArray(f.boxes) || f.boxes.length < 2) { bad('needs "boxes": a list of at least two'); break }
      const names = f.boxes.flat()
      for (const m of f.mods ?? []) if (!m.from || !names.includes(m.to)) bad(`has a mod to "${m.to}", which isn't one of its boxes`)
      break
    }
    case 'curve':
      if (!f.x || !f.y) bad('needs "x" and "y": the names of its axes')
      if (!Array.isArray(f.lines) || !f.lines.length || !f.lines.every((l) => Array.isArray(l.points) && l.points.length >= 2 && l.points.every((p) => Array.isArray(p) && p.length === 2 && within(p[0], 0, 1) && within(p[1], 0, 1) && num(p[0]) && num(p[1])))) bad('needs "lines": each with at least two points [x, y], x and y from 0 to 1')
      for (const m of f.marks ?? []) if (!m.label || (m.x == null && m.y == null) || !within(m.x, 0, 1) || !within(m.y, 0, 1)) bad('has a mark that needs a label and an x or a y from 0 to 1')
      break
    case 'bars':
      if (!Array.isArray(f.values) || !f.values.length || !f.values.every((v) => within(v, 0, 1) && num(v))) bad('needs "values": numbers from 0 to 1')
      if (f.labels && f.labels.length !== f.values.length) bad('has a different number of labels and values')
      break
  }
  for (const s of f.sliders ?? []) {
    if (!s.set || !s.label || !num(s.min) || !num(s.max) || s.max <= s.min) { bad('has a slider that needs "set", "label", "min" and a larger "max"'); continue }
    const v = getPath(f, s.set)
    if (!num(v)) bad(`has a slider that sets "${s.set}", which isn't a number written in the figure (write its starting value)`)
    else if ((v as number) < s.min || (v as number) > s.max) bad(`has a slider on "${s.set}" whose starting value is outside its min…max`)
  }
  return out
}
