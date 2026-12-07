import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { getPath, harmonicsOf, setPath, shapeAt, type Fig, type WaveSpec } from './figures'

// A concept's figures (format: figures.ts, the guide's "Figures"): the idea drawn, with sliders that change one
// number of the drawing while the reader drags. Plain SVG in the page's own colors; nothing here makes sound
// (the synth beside it does that).

const W = 560
const LINE = 'var(--text-h)', ACCENT = 'var(--primary)', IDEA = 'var(--idea)', MUTED = 'var(--muted)', GRID = 'var(--border)'
const label = { fontSize: 12, fill: MUTED } as const
const strong = { fontSize: 12, fill: LINE } as const

/** Seconds since the figure was first drawn, for the ones that move. */
function useClock(on: boolean): number {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!on || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    const t0 = performance.now()
    const tick = () => { setT((performance.now() - t0) / 1000); frame = requestAnimationFrame(tick) }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [on])
  return t
}

const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')

/** A wave as a path across `x0…x1`, `mid` its center line and `h` its half height at full level. */
function wavePath(w: WaveSpec, x0: number, x1: number, mid: number, h: number, n = 260): string {
  const cycles = w.cycles ?? 2, amp = w.amp ?? 1, phase = (w.phase ?? 0) / 360
  const pts: [number, number][] = []
  for (let i = 0; i <= n; i++) { const k = i / n; pts.push([x0 + (x1 - x0) * k, mid - h * amp * shapeAt(w, k * cycles + phase)]) }
  return path(pts)
}

function Wave({ f }: { f: Extract<Fig, { fig: 'wave' }> }) {
  const lane = 78, x0 = 86, x1 = W - 14
  const waves = f.waves
  const sum = f.sum && waves.length > 1
  const lanes = f.overlay ? 1 : waves.length
  const pad = f.mark === 'amplitude' ? 16 : 0
  const H = pad + (lanes + (sum ? 1 : 0)) * lane + (f.mark === 'cycle' ? 22 : 6)
  const cols = [LINE, ACCENT, IDEA, MUTED]
  const sumPath = () => {
    const pts: [number, number][] = [], mid = lanes * lane + lane / 2, peak = waves.reduce((a, w) => a + (w.amp ?? 1), 0) || 1
    for (let i = 0; i <= 260; i++) {
      const k = i / 260
      const v = waves.reduce((a, w) => a + (w.amp ?? 1) * shapeAt(w, k * (w.cycles ?? 2) + (w.phase ?? 0) / 360), 0) / peak
      pts.push([x0 + (x1 - x0) * k, mid - 30 * v])
    }
    return path(pts)
  }
  const first = waves[0], cyc = first?.cycles ?? 2
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      <g transform={`translate(0 ${pad})`}>
      {waves.map((w, i) => {
        const mid = (f.overlay ? 0 : i) * lane + lane / 2, d = wavePath(w, x0, x1, mid, 30)
        return (
          <g key={i}>
            {(!f.overlay || i === 0) && <line x1={x0} x2={x1} y1={mid} y2={mid} stroke={GRID} />}
            <path d={d} fill="none" stroke={cols[i % cols.length]} strokeWidth={2} strokeLinejoin="round" />
            {w.label ? <text x={8} y={f.overlay ? 16 + i * 16 : mid + 4} style={{ ...strong, fill: cols[i % cols.length] }}>{w.label}</text> : null}
            {f.trace && i === 0 ? <circle r={4.5} fill={ACCENT}><animateMotion dur="4s" repeatCount="indefinite" path={d} /></circle> : null}
          </g>
        )
      })}
      {sum ? (
        <g>
          <line x1={x0} x2={x1} y1={lanes * lane + lane / 2} y2={lanes * lane + lane / 2} stroke={GRID} />
          <path d={sumPath()} fill="none" stroke={ACCENT} strokeWidth={2.5} strokeLinejoin="round" />
          <text x={8} y={lanes * lane + lane / 2 + 4} style={{ ...strong, fill: ACCENT }}>Added</text>
        </g>
      ) : null}
      {f.mark === 'cycle' && first ? (() => {
        const xa = x0, xb = x0 + (x1 - x0) / cyc, y = lanes * lane + (sum ? lane : 0) + 4
        return <g><path d={`M${xa} ${y - 6} V${y} H${xb} V${y - 6}`} fill="none" stroke={IDEA} strokeWidth={2} /><text x={(xa + xb) / 2} y={y + 15} textAnchor="middle" style={{ ...strong, fill: IDEA }}>one cycle</text></g>
      })() : null}
      {f.mark === 'amplitude' && first ? (() => {
        const mid = lane / 2, top = mid - 30 * (first.amp ?? 1), x = x0 - 14
        return <g><path d={`M${x} ${mid} V${top} M${x - 4} ${top + 6} L${x} ${top} L${x + 4} ${top + 6}`} fill="none" stroke={IDEA} strokeWidth={2} /><text x={8} y={top - 6} style={{ ...strong, fill: IDEA }}>amplitude</text></g>
      })() : null}
      </g>
    </svg>
  )
}

/** How much of a frequency gets through a filter: `r` is the frequency over the cutoff. */
function gain(type: string, r: number, resonance: number, slope: number): number {
  const n = slope >= 24 ? 4 : 2, q = 0.7 + resonance * 9
  const peak = 1 + resonance * 2.4 * Math.exp(-(Math.log2(Math.max(r, 1e-6)) ** 2) / 0.06)
  if (type === 'high-pass') return (r ** n / Math.sqrt(1 + r ** (2 * n))) * peak
  if (type === 'band-pass') return (r / q) / Math.sqrt((1 - r * r) ** 2 + (r / q) ** 2) * Math.max(1, q * 0.6)
  if (type === 'notch') return Math.abs(1 - r * r) / Math.sqrt((1 - r * r) ** 2 + (r / (q * 0.5)) ** 2)
  return (1 / Math.sqrt(1 + r ** (2 * n))) * peak
}

function Filter({ f }: { f: Extract<Fig, { fig: 'filter' }> }) {
  const H = 170, x0 = 14, x1 = W - 14, top = 14, bottom = H - 30
  const res = f.resonance ?? 0, slope = f.slope ?? 12, cutoff = f.cutoff ?? 0.5
  const y = (g: number) => { const db = 20 * Math.log10(Math.max(g, 1e-4)); return top + (bottom - top) * Math.min(1, Math.max(0, (14 - db) / 50)) }
  const pts: [number, number][] = []
  for (let i = 0; i <= 300; i++) {
    const k = i / 300
    const g = f.type === 'comb'
      ? 1 - (0.25 + 0.7 * res) * (0.5 + 0.5 * Math.cos(2 * Math.PI * k * (2 + 10 * (1 - cutoff))))
      : gain(f.type, 2 ** ((k - cutoff) * 10), res, slope)
    pts.push([x0 + (x1 - x0) * k, y(g)])
  }
  const cx = x0 + (x1 - x0) * cutoff
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      <path d={`${path(pts)} L${x1} ${bottom} L${x0} ${bottom} Z`} fill={ACCENT} opacity={0.14} />
      <path d={path(pts)} fill="none" stroke={ACCENT} strokeWidth={2.5} />
      <line x1={x0} x2={x1} y1={bottom} y2={bottom} stroke={GRID} />
      {f.type !== 'comb' ? <g><line x1={cx} x2={cx} y1={top} y2={bottom} stroke={IDEA} strokeDasharray="4 4" strokeWidth={1.5} /><text x={cx} y={top - 2} textAnchor="middle" style={{ ...strong, fill: IDEA }}>cutoff</text></g> : null}
      <text x={x0} y={H - 10} style={label}>low frequencies</text>
      <text x={x1} y={H - 10} textAnchor="end" style={label}>high frequencies</text>
      <text x={x0 + 4} y={top + 12} style={label}>passes</text>
      <text x={x0 + 4} y={bottom - 6} style={label}>removed</text>
    </svg>
  )
}

function Spectrum({ f }: { f: Extract<Fig, { fig: 'spectrum' }> }) {
  const H = 184, count = Math.max(1, Math.round(f.count ?? 16))
  const raw = harmonicsOf(f, count)
  const flt = f.filter
  const amps = raw.map((a, i) => (flt ? a * Math.min(2.2, gain(flt.type, (i + 1) / Math.max(0.2, flt.cutoff), flt.resonance ?? 0, flt.slope ?? 12)) : a))
  const split = f.wave ? W * 0.58 : W
  const x0 = 26, x1 = split - 14, top = 14, bottom = H - 44, bw = (x1 - x0) / count
  const h = (a: number) => (bottom - top) * Math.min(1, a)
  // A bar is never wider than a few harmonics' worth, however few are drawn.
  const barW = Math.min(bw * 0.6, 26)
  const curve: [number, number][] = flt ? Array.from({ length: 121 }, (_, i) => { const k = 0.5 + (i / 120) * count; return [x0 + (k - 0.5) * bw, bottom - (bottom - top) * Math.min(1, gain(flt.type, k / Math.max(0.2, flt.cutoff), flt.resonance ?? 0, flt.slope ?? 12) / 1.6)] as [number, number] }) : []
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      {raw.map((a, i) => <rect key={`g${i}`} x={x0 + i * bw + (bw - barW) / 2} width={barW} y={bottom - h(a)} height={h(a)} fill={GRID} />)}
      {amps.map((a, i) => <rect key={i} x={x0 + i * bw + (bw - barW) / 2} width={barW} y={bottom - h(a)} height={h(a)} fill={i === 0 ? IDEA : ACCENT} />)}
      {flt ? <path d={path(curve)} fill="none" stroke={LINE} strokeWidth={1.5} strokeDasharray="5 4" /> : null}
      <line x1={x0} x2={x1} y1={bottom} y2={bottom} stroke={GRID} />
      {raw.map((_, i) => (count <= 20 || i % 2 === 0 ? <text key={i} x={x0 + i * bw + bw / 2} y={bottom + 13} textAnchor="middle" style={{ ...label, fontSize: 10 }}>{i + 1}</text> : null))}
      <text x={x0} y={H - 4} style={label}>harmonic 1 is the pitch you hear; the rest color it</text>
      {f.wave ? <path d={wavePath({ harmonics: amps, cycles: 2 }, split + 6, W - 10, (top + bottom) / 2, 44)} fill="none" stroke={LINE} strokeWidth={2} /> : null}
      {f.wave ? <text x={(split + W) / 2} y={H - 4} textAnchor="middle" style={label}>the wave they make</text> : null}
    </svg>
  )
}

function Envelope({ f }: { f: Extract<Fig, { fig: 'envelope' }> }) {
  const H = 180, x0 = 16, x1 = W - 16, top = 30, bottom = H - 38
  const stages: [string, number][] = [['Delay', f.delay ?? 0], ['Attack', f.attack ?? 0.2], ['Hold', f.hold ?? 0], ['Decay', f.decay ?? 0.4], ['Sustain', f.held ?? 1], ['Release', f.release ?? 0.5]]
  const total = stages.reduce((a, [, d]) => a + Math.max(0, d), 0) || 1
  const sus = Math.min(1, Math.max(0, f.sustain ?? 0.6))
  const X = (t: number) => x0 + (x1 - x0) * (t / total), Y = (v: number) => bottom - (bottom - top) * v
  let t = 0
  const at: number[] = stages.map(([, d]) => { const s = t; t += Math.max(0, d); return s })
  const [tD, tA, tH, tDc, tS, tR] = at, end = total
  const d = `M${X(tD)} ${Y(0)} L${X(tA)} ${Y(0)} L${X(tH)} ${Y(1)} L${X(tDc)} ${Y(1)} Q${X(tDc + (tS - tDc) * 0.25)} ${Y(sus)} ${X(tS)} ${Y(sus)} L${X(tR)} ${Y(sus)} Q${X(tR + (end - tR) * 0.25)} ${Y(0)} ${X(end)} ${Y(0)}`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      <path d={`${d} Z`} fill={ACCENT} opacity={0.14} />
      <path d={d} fill="none" stroke={ACCENT} strokeWidth={2.5} strokeLinejoin="round" />
      <line x1={x0} x2={x1} y1={bottom} y2={bottom} stroke={GRID} />
      {stages.map(([name, len], i) => (len > 0 ? (
        <g key={name}>
          {i > 0 ? <line x1={X(at[i])} x2={X(at[i])} y1={top - 6} y2={bottom} stroke={GRID} strokeDasharray="3 4" /> : null}
          <text x={(X(at[i]) + X(at[i] + len)) / 2} y={bottom + 15} textAnchor="middle" style={strong}>{name}</text>
        </g>
      ) : null))}
      <text x={X(0)} y={16} style={{ ...strong, fill: IDEA }}>key down</text>
      <path d={`M${X(0)} 20 V${top - 2}`} stroke={IDEA} strokeWidth={2} />
      <text x={X(tR)} y={16} textAnchor="middle" style={{ ...strong, fill: IDEA }}>key up</text>
      <path d={`M${X(tR)} 20 V${bottom}`} stroke={IDEA} strokeWidth={2} strokeDasharray="4 4" />
      <text x={x1} y={H - 6} textAnchor="end" style={label}>time</text>
    </svg>
  )
}

/** A modulation source's value 0…1 at time `t` (in cycles). */
function sourceAt(shape: string, t: number): number {
  const k = t - Math.floor(t)
  const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }
  if (shape === 'steps') return rnd(Math.floor(t * 4))
  if (shape === 'random') { const i = Math.floor(t * 3), u = t * 3 - i, s = u * u * (3 - 2 * u); return rnd(i) * (1 - s) + rnd(i + 1) * s }
  if (shape === 'envelope') return k < 0.12 ? k / 0.12 : Math.max(0, 1 - (k - 0.12) / 0.6) ** 2
  return 0.5 + 0.5 * shapeAt({ shape: shape as WaveSpec['shape'] }, t)
}

function Motion({ f }: { f: Extract<Fig, { fig: 'motion' }> }) {
  const H = 150, clock = useClock(true)
  const cycles = f.source.cycles ?? 2, shape = f.source.shape ?? 'sine'
  const sx0 = 14, sx1 = W * 0.5, mid = 62, hh = 36
  const pts: [number, number][] = Array.from({ length: 201 }, (_, i) => [sx0 + (sx1 - sx0) * (i / 200), mid + hh - 2 * hh * sourceAt(shape, (i / 200) * cycles)])
  const now = (clock * 0.25) % 1, v = sourceAt(shape, now * cycles)
  const center = Math.min(1, Math.max(0, f.center ?? 0.4)), depth = Math.min(1, Math.max(-1, f.depth ?? 0.4))
  const lo = f.bipolar ? center - depth / 2 : center, value = Math.min(1, Math.max(0, lo + depth * v))
  const a = Math.min(1, Math.max(0, Math.min(lo, lo + depth))), b = Math.min(1, Math.max(0, Math.max(lo, lo + depth)))
  const tx0 = W * 0.6, tx1 = W - 20, ty = mid, X = (k: number) => tx0 + (tx1 - tx0) * k
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      <line x1={sx0} x2={sx1} y1={mid + hh} y2={mid + hh} stroke={GRID} />
      <path d={path(pts)} fill="none" stroke={LINE} strokeWidth={2} strokeLinejoin="round" />
      <circle cx={sx0 + (sx1 - sx0) * now} cy={mid + hh - 2 * hh * v} r={5} fill={ACCENT} />
      <text x={sx0} y={H - 12} style={label}>the source, over time</text>
      <path d={`M${sx1 + 10} ${mid} H${tx0 - 14} m-7 -5 l7 5 l-7 5`} fill="none" stroke={MUTED} strokeWidth={1.5} />
      <line x1={tx0} x2={tx1} y1={ty} y2={ty} stroke={GRID} strokeWidth={6} strokeLinecap="round" />
      <line x1={X(a)} x2={X(b)} y1={ty} y2={ty} stroke={ACCENT} strokeWidth={6} strokeLinecap="round" opacity={0.45} />
      <path d={`M${X(center)} ${ty - 16} V${ty + 16}`} stroke={LINE} strokeWidth={2} />
      <text x={X(center)} y={ty - 22} textAnchor="middle" style={strong}>where it is set</text>
      <circle cx={X(value)} cy={ty} r={7} fill={ACCENT} />
      <text x={(tx0 + tx1) / 2} y={H - 12} textAnchor="middle" style={label}>{f.target ?? 'the control'}: where it is right now</text>
    </svg>
  )
}

function Table({ f }: { f: Extract<Fig, { fig: 'table' }> }) {
  const n = f.frames.length, H = 190
  const pos = Math.min(1, Math.max(0, f.position ?? 0)), at = pos * (n - 1), sel = Math.round(at)
  const sx = 14, w = W * 0.42, dx = Math.min(16, 150 / Math.max(1, n - 1)), dy = Math.min(11, 100 / Math.max(1, n - 1))
  const spec = (i: number): WaveSpec => { const fr = f.frames[i]; return typeof fr === 'string' ? { shape: fr as WaveSpec['shape'], cycles: 1 } : { ...fr, cycles: 1 } }
  // The frame being played: between two neighbors, a blend of them.
  const i0 = Math.floor(at), i1 = Math.min(n - 1, i0 + 1), mix = at - i0
  const blend: [number, number][] = Array.from({ length: 161 }, (_, k) => { const t = k / 160; return [W * 0.62 + (W * 0.34) * t, 95 - 46 * ((1 - mix) * shapeAt(spec(i0), t) + mix * shapeAt(spec(i1), t))] })
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      {f.frames.map((_, j) => { const i = n - 1 - j, x = sx + i * dx, y = 150 - i * dy; return <path key={i} d={wavePath(spec(i), x, x + w - (n - 1) * dx * 0.2, y, 16, 80)} fill="none" stroke={i === sel ? ACCENT : MUTED} strokeWidth={i === sel ? 2.5 : 1.2} opacity={i === sel ? 1 : 0.7} /> })}
      <text x={sx} y={H - 6} style={label}>the table: frame 1 at the front</text>
      <line x1={W * 0.62} x2={W * 0.96} y1={95} y2={95} stroke={GRID} />
      <path d={path(blend)} fill="none" stroke={ACCENT} strokeWidth={2.5} strokeLinejoin="round" />
      <text x={W * 0.79} y={H - 6} textAnchor="middle" style={label}>the frame being played</text>
    </svg>
  )
}

const BLACK = [1, 3, 6, 8, 10]
function Keys({ f }: { f: Extract<Fig, { fig: 'keys' }> }) {
  const H = 150, from = Math.round(f.from), to = Math.round(f.to)
  const whites: number[] = []
  for (let n = from; n <= to; n++) if (!BLACK.includes(((n % 12) + 12) % 12)) whites.push(n)
  const x0 = 14, ww = (W - 28) / Math.max(1, whites.length), top = 40, kh = 70
  const xOf = (n: number) => { const pc = ((n % 12) + 12) % 12; if (!BLACK.includes(pc)) return x0 + whites.indexOf(n) * ww + ww / 2; return x0 + (whites.indexOf(n - 1) + 1) * ww }
  const marked = new Map((f.mark ?? []).map((m) => [Math.round(m.note), m]))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      {whites.map((n, i) => <rect key={n} x={x0 + i * ww} y={top} width={ww - 1} height={kh} rx={2} fill={marked.has(n) ? ACCENT : 'var(--card)'} stroke={MUTED} />)}
      {Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((n) => BLACK.includes(((n % 12) + 12) % 12) && whites.includes(n - 1)).map((n) => <rect key={n} x={xOf(n) - ww * 0.3} y={top} width={ww * 0.6} height={kh * 0.62} rx={2} fill={marked.has(n) ? ACCENT : LINE} />)}
      {[...marked.values()].map((m) => (m.label ? <text key={m.note} x={xOf(Math.round(m.note))} y={top + kh + 16} textAnchor="middle" style={strong}>{m.label}</text> : null))}
      {f.span ? (() => { const a = xOf(Math.round(f.span.from)), b = xOf(Math.round(f.span.to)); return <g><path d={`M${a} ${top - 6} V${top - 14} H${b} V${top - 6}`} fill="none" stroke={IDEA} strokeWidth={2} /><text x={(a + b) / 2} y={top - 19} textAnchor="middle" style={{ ...strong, fill: IDEA }}>{f.span.label}</text></g> })() : null}
    </svg>
  )
}

function Chain({ f }: { f: Extract<Fig, { fig: 'chain' }> }) {
  const cols = f.boxes.map((b) => (Array.isArray(b) ? b : [b]))
  const rows = Math.max(...cols.map((c) => c.length)), bh = 34, gap = 10
  const mods = f.mods ?? []
  const pathH = rows * bh + (rows - 1) * gap, H = pathH + 20 + (mods.length ? 66 : 0)
  const cw = (W - 28) / cols.length, bw = Math.min(124, cw - 26)
  const cx = (i: number) => 14 + cw * i + cw / 2, mid = 10 + pathH / 2
  const colOf = (name: string) => cols.findIndex((c) => c.includes(name))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      {cols.map((c, i) => {
        const h = c.length * bh + (c.length - 1) * gap, y0 = mid - h / 2
        return (
          <g key={i}>
            {c.map((name, j) => (
              <g key={name}>
                <rect x={cx(i) - bw / 2} y={y0 + j * (bh + gap)} width={bw} height={bh} rx={7} fill="var(--card)" stroke={LINE} strokeWidth={1.5} />
                <text x={cx(i)} y={y0 + j * (bh + gap) + bh / 2 + 4} textAnchor="middle" style={strong}>{name}</text>
              </g>
            ))}
            {i < cols.length - 1 ? <path d={`M${cx(i) + bw / 2 + 4} ${mid} H${cx(i + 1) - bw / 2 - 6} m-7 -5 l7 5 l-7 5`} fill="none" stroke={ACCENT} strokeWidth={2} /> : null}
          </g>
        )
      })}
      {(() => {
        // Each source under the box it moves, in the boxes' order, pushed apart where two would touch.
        const list = mods.map((m) => ({ m, i: colOf(m.to) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i)
        const xs = list.map((x) => cx(x.i))
        for (let k = 1; k < xs.length; k++) xs[k] = Math.max(xs[k], xs[k - 1] + 112)
        for (let k = xs.length - 1; k >= 0; k--) xs[k] = Math.min(xs[k], W - 58 - (xs.length - 1 - k) * 112)
        return list.map(({ m, i }, k) => {
          const x = Math.max(58, xs[k]), y = pathH + 58
          const under = mid + (cols[i].length * bh + (cols[i].length - 1) * gap) / 2 + 5
          return (
            <g key={k}>
              <rect x={x - 50} y={y - 14} width={100} height={28} rx={14} fill="var(--card)" stroke={IDEA} strokeWidth={1.5} />
              <text x={x} y={y + 4} textAnchor="middle" style={{ ...strong, fill: IDEA }}>{m.from}</text>
              <path d={`M${x} ${y - 16} L${cx(i)} ${under} m-5 7 l5 -7 l5 7`} fill="none" stroke={IDEA} strokeWidth={1.5} strokeDasharray="5 4" />
            </g>
          )
        })
      })()}
    </svg>
  )
}

function Curve({ f }: { f: Extract<Fig, { fig: 'curve' }> }) {
  const H = 200, x0 = 44, x1 = W - 16, top = 14, bottom = H - 34
  const X = (v: number) => x0 + (x1 - x0) * v, Y = (v: number) => bottom - (bottom - top) * v
  const cols = [ACCENT, LINE, IDEA]
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      <path d={`M${x0} ${top} V${bottom} H${x1}`} fill="none" stroke={GRID} strokeWidth={1.5} />
      {f.lines.map((l, i) => {
        const pts: [number, number][] = f.steps ? l.points.flatMap(([x, y], k) => (k < l.points.length - 1 ? [[X(x), Y(y)], [X(l.points[k + 1][0]), Y(y)]] : [[X(x), Y(y)]]) as [number, number][]) : l.points.map(([x, y]) => [X(x), Y(y)] as [number, number])
        const last = l.points[l.points.length - 1]
        return (
          <g key={i}>
            <path d={path(pts)} fill="none" stroke={cols[i % cols.length]} strokeWidth={2.5} strokeLinejoin="round" strokeDasharray={l.dashed ? '6 5' : undefined} />
            {l.label && last ? <text x={Math.min(x1 - 4, X(last[0]))} y={Y(last[1]) - 8 < top + 11 ? Y(last[1]) + 18 + i * 14 : Y(last[1]) - 8} textAnchor="end" style={{ ...strong, fill: cols[i % cols.length] }}>{l.label}</text> : null}
          </g>
        )
      })}
      {(f.marks ?? []).map((m, i) => (m.x != null
        ? <g key={i}><line x1={X(m.x)} x2={X(m.x)} y1={top} y2={bottom} stroke={IDEA} strokeDasharray="4 4" strokeWidth={1.5} /><text x={X(m.x) + 5} y={top + 12} style={{ ...strong, fill: IDEA }}>{m.label}</text></g>
        : <g key={i}><line x1={x0} x2={x1} y1={Y(m.y ?? 0)} y2={Y(m.y ?? 0)} stroke={IDEA} strokeDasharray="4 4" strokeWidth={1.5} /><text x={x0 + 6} y={Y(m.y ?? 0) - 6} style={{ ...strong, fill: IDEA }}>{m.label}</text></g>))}
      <text x={(x0 + x1) / 2} y={H - 8} textAnchor="middle" style={label}>{f.x}</text>
      <text transform={`translate(16 ${(top + bottom) / 2}) rotate(-90)`} textAnchor="middle" style={label}>{f.y}</text>
    </svg>
  )
}

function Bars({ f }: { f: Extract<Fig, { fig: 'bars' }> }) {
  const H = 160, x0 = 14, x1 = W - 14, top = 12, bottom = H - 40, n = f.values.length, bw = (x1 - x0) / Math.max(1, n)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img">
      {f.values.map((v, i) => { const h = (bottom - top) * Math.min(1, Math.max(0, v)); return <rect key={i} x={x0 + i * bw + bw * 0.18} width={Math.min(60, bw * 0.64)} y={bottom - h} height={h} rx={3} fill={i === 0 ? IDEA : ACCENT} /> })}
      <line x1={x0} x2={x1} y1={bottom} y2={bottom} stroke={GRID} />
      {(f.labels ?? []).map((t, i) => <text key={i} x={x0 + i * bw + bw * 0.18 + Math.min(60, bw * 0.64) / 2} y={bottom + 14} textAnchor="middle" style={strong}>{t}</text>)}
      {f.x ? <text x={x1} y={H - 6} textAnchor="end" style={label}>{f.x}</text> : null}
    </svg>
  )
}

/** A figure, with its sliders and caption. */
export function Figure({ fig }: { fig: Fig }) {
  const sliders = fig.sliders ?? []
  const [values, setValues] = useState<Record<string, number>>({})
  const f = useMemo(() => sliders.reduce((acc, s) => (values[s.set] == null ? acc : setPath(acc, s.set, values[s.set])), fig), [fig, values]) // eslint-disable-line react-hooks/exhaustive-deps
  let body: ReactNode = null
  if (f.fig === 'wave') body = <Wave f={f} />
  else if (f.fig === 'spectrum') body = <Spectrum f={f} />
  else if (f.fig === 'filter') body = <Filter f={f} />
  else if (f.fig === 'envelope') body = <Envelope f={f} />
  else if (f.fig === 'motion') body = <Motion f={f} />
  else if (f.fig === 'table') body = <Table f={f} />
  else if (f.fig === 'keys') body = <Keys f={f} />
  else if (f.fig === 'chain') body = <Chain f={f} />
  else if (f.fig === 'curve') body = <Curve f={f} />
  else if (f.fig === 'bars') body = <Bars f={f} />
  return (
    <figure className="syn-fig" data-fig={fig.fig}>
      {body}
      {sliders.map((s) => {
        const v = values[s.set] ?? (getPath(fig, s.set) as number)
        return (
          <label key={s.set} className="syn-fig-slider">
            <span>{s.label}</span>
            <input type="range" min={s.min} max={s.max} step={s.step ?? (s.max - s.min) / 100} value={v} onChange={(e) => setValues((was) => ({ ...was, [s.set]: Number(e.target.value) }))} />
          </label>
        )
      })}
      {fig.caption ? <figcaption>{fig.caption}</figcaption> : null}
    </figure>
  )
}
