import { useEffect, useRef } from 'react'
import type { SynthEngine } from '../../../web/engine-client.js'
import { showNote } from '../engine/midi'
import type { Phrase } from './format.ts'

// What the manual's Play button plays, so a reader can hear a control while both hands are on the mouse: a
// held note or chord, or a short pattern looped at the synth's tempo.
//
// The notes are scheduled on the audio clock, a little ahead of time, and the audio thread plays each in the
// block its moment falls in (engine-worklet.js, timed messages). So the rhythm holds steady while the page is
// busy redrawing a control that is being dragged; a timer on the page would drift with every redraw. The
// on-screen keys light up from timers, which may run a little late: only the picture, never the sound.

interface PhraseDef {
  name: string
  /** Held for as long as Play is on. */
  hold?: number[]
  /** A pattern: the notes starting on each step (null: a rest), `per` steps to the beat, each held for `gate`
   *  of its step. */
  steps?: (number[] | null)[]
  per?: number
  gate?: number
}

export const PHRASE_DEFS: Record<Phrase, PhraseDef> = {
  note: { name: 'Held note', hold: [48] },
  chord: { name: 'Held chord', hold: [48, 55, 60, 64] },
  notes: { name: 'Repeating note', steps: [[48]], per: 1, gate: 0.6 },
  arp: { name: 'Arpeggio', steps: [[48], [55], [60], [63], [67], [63], [60], [55]], per: 2, gate: 0.8 },
  bass: { name: 'Bass line', steps: [[36], null, [36], [48], null, [36], [39], null, [36], null, [43], [36], null, [34], [36], null], per: 4, gate: 0.7 },
}

const VELOCITY = 0.8
/** How far ahead of the audio clock notes are handed to the audio thread, and how often more are (seconds, ms).
 *  Far enough that a page held up for a second drops nothing; Stop and a change of phrase take the notes
 *  already handed over back (cancelTimed), so the distance costs nothing but a tempo change's promptness. */
const AHEAD = 1.5
const EVERY = 40

/** Plays `phrase` while `playing`, once the engine is running. `bpm` is read at each step, so the tempo can
 *  change while it plays. `restart` is any value that changes when the patch is replaced (the engine drops its
 *  voices then): the phrase starts again. Everything it holds is let go when it stops or the phrase changes. */
export function usePhrase(playing: boolean, phrase: Phrase, engine: SynthEngine | null, ctx: AudioContext | null, bpm: () => number, restart: unknown) {
  const latest = useRef(bpm)
  latest.current = bpm
  useEffect(() => {
    if (!playing || !engine || !ctx) return
    const def = PHRASE_DEFS[phrase]
    const sounding = new Set<number>()
    const timers = new Set<number>()
    /** The keys' picture, at the moment the audio clock reaches `at`. */
    const picture = (n: number, on: boolean, at: number) => {
      const id = window.setTimeout(() => { timers.delete(id); showNote(n, on) }, Math.max(0, (at - ctx.currentTime) * 1000))
      timers.add(id)
    }
    let tick = 0
    if (def.hold) {
      for (const n of def.hold) { engine.noteOn(n, VELOCITY); sounding.add(n); showNote(n, true) }
    } else if (def.steps) {
      const steps = def.steps
      let at = 0, next = ctx.currentTime + 0.08
      const fill = () => {
        const now = ctx.currentTime
        const length = () => 60 / Math.max(20, latest.current()) / (def.per ?? 1)
        // The page was held up for longer than the notes were scheduled ahead: the steps missed are left out,
        // and the pattern carries on in time.
        while (next < now) { next += length(); at++ }
        while (next < now + AHEAD) {
          const len = length(), notes = steps[at % steps.length]
          if (notes) {
            const off = next + len * (def.gate ?? 0.8)
            for (const n of notes) {
              engine.noteOnAt(n, VELOCITY, next); engine.noteOffAt(n, off)
              sounding.add(n)
              picture(n, true, next); picture(n, false, off)
            }
          }
          next += len; at++
        }
      }
      fill()
      tick = window.setInterval(fill, EVERY)
    }
    return () => {
      window.clearInterval(tick)
      for (const id of timers) window.clearTimeout(id)
      engine.cancelTimed()
      for (const n of sounding) { engine.noteOff(n); showNote(n, false) }
    }
  }, [playing, phrase, engine, ctx, restart])
}
