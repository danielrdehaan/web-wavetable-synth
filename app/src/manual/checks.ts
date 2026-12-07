import type { Check, ModCheck, PointRef, Start, UiPatch } from './format.ts'

// A step's check against the synth as it stands. Pure: the page (Manual.tsx) reads the store into a
// ManualState twenty times a second, and the build's lint asks whether a check already passes on an
// exercise's start.

export interface StateMod { src: string; dst: string; amt: number; bipolar: boolean; stereo: boolean; bypass: boolean }

export interface ManualState {
  /** Every control's value, in the engine's units. */
  values: Record<string, number>
  mods: StateMod[]
  ui: UiPatch
  /** How many notes are held. */
  held: number
  /** The values the exercise started from (for `changed`). */
  initial: Record<string, number>
  /** A control's range (max − min), for a depth in its units. */
  range: (id: string) => number
  /** Whether a part is on screen. */
  showing: (ref: PointRef) => boolean
}

function modMatches(m: StateMod, c: ModCheck, range: (id: string) => number): boolean {
  if (c.src != null && m.src !== c.src) return false
  if (c.dst != null && m.dst !== c.dst) return false
  const amount = Math.abs(m.amt), depth = amount * range(m.dst)
  if (c.minAmount != null && amount < c.minAmount - 1e-9) return false
  if (c.maxAmount != null && amount > c.maxAmount + 1e-9) return false
  if (c.minDepth != null && depth < c.minDepth - 1e-9) return false
  if (c.maxDepth != null && depth > c.maxDepth + 1e-9) return false
  if (c.negative != null && (m.amt < 0) !== c.negative) return false
  if (c.bipolar != null && m.bipolar !== c.bipolar) return false
  if (c.stereo != null && m.stereo !== c.stereo) return false
  if (c.bypass != null && m.bypass !== c.bypass) return false
  return true
}

const isSet = (v: unknown) => v != null && v !== false && v !== '' && v !== 0

/** Whether `check` holds. `memo` is the step's own memory (how far a `then` has got): pass the same map each
 *  time for the same step, and a new one when its exercise starts again. */
export function checkPasses(check: Check, s: ManualState, memo: Map<string, number>): boolean {
  if ('param' in check) {
    const v = s.values[check.param.id]
    if (v == null) return false
    if (check.param.equals != null && Math.abs(v - check.param.equals) > 1e-6) return false
    if (check.param.min != null && v < check.param.min - 1e-9) return false
    if (check.param.max != null && v > check.param.max + 1e-9) return false
    return true
  }
  if ('changed' in check) {
    const id = typeof check.changed === 'string' ? check.changed : check.changed.id
    const by = typeof check.changed === 'string' ? 0 : check.changed.by ?? 0
    const now = s.values[id], was = s.initial[id]
    if (now == null || was == null) return false
    return by > 0 ? Math.abs(now - was) >= by - 1e-9 : Math.abs(now - was) > 1e-9
  }
  if ('mod' in check) return s.mods.some((m) => modMatches(m, check.mod, s.range))
  if ('mods' in check) {
    const n = s.mods.length, c = check.mods
    return (c.count == null || n === c.count) && (c.min == null || n >= c.min) && (c.max == null || n <= c.max)
  }
  if ('ui' in check) {
    const v = s.ui[check.ui.key]
    if (check.ui.set != null) return isSet(v) === check.ui.set
    return JSON.stringify(v ?? null) === JSON.stringify(check.ui.equals ?? null)
  }
  if ('held' in check) return s.held >= check.held
  if ('showing' in check) return s.showing(check.showing)
  if ('all' in check) return check.all.every((c) => checkPasses(c, s, memo))
  if ('any' in check) return check.any.some((c) => checkPasses(c, s, memo))
  if ('not' in check) return !checkPasses(check.not, s, memo)
  if ('then' in check) {
    const list = check.then, key = JSON.stringify(check)
    let at = memo.get(key) ?? 0
    while (at < list.length - 1 && checkPasses(list[at], s, memo)) at++
    memo.set(key, at)
    return at === list.length - 1 && checkPasses(list[at], s, memo)
  }
  return false
}

/** A check whose result is read from the window, not from settings: it ticks at once (no hold). */
export const isInstant = (check: Check): boolean => 'ui' in check || 'held' in check || 'showing' in check

/** The interface state every exercise starts from (the store's own, store.tsx INIT_UI). */
export const START_UI: UiPatch = { page: 'voice', env: 0, lfo: 0, rand: 0, envZoom: 1 }

/** The state an exercise starts in, for the lint: the init patch (`init`), then the start's values, routings
 *  and interface state. Nothing is on screen and no note is held. */
export function startState(start: Start | undefined, init: Record<string, number>, range: (id: string) => number): ManualState {
  const values = { ...init, ...(start?.values ?? {}) }
  return {
    values, initial: values, held: 0, range, showing: () => false,
    ui: { ...START_UI, ...(start?.ui ?? {}) },
    mods: (start?.mods ?? []).map((m) => ({ src: m.src, dst: m.dst, amt: m.amount ?? 0, bipolar: !!m.bipolar, stereo: !!m.stereo, bypass: !!m.bypass })),
  }
}
