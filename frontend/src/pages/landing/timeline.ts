// What the live experiment shows at each moment of its loop. Pure: time in, frame out, so
// the pacing can be tested, and a paused demo is just a time that doesn't move.
// No imports with aliases: Node's test runner loads this file.
//
// The rhythm is cause, beat, effect: type (0.8 s), press, the first result 0.75 s later,
// then one every quarter second; the best is marked, a note is typed, and it holds.

export type ExperimentState = 'idle' | 'running' | 'converging' | 'found'

export const RUNS = 15
/** The app lets a user have five runs queued or running at once, so they go in fives. */
export const MAX_ACTIVE = 5

export const QUESTION = 'Does momentum get closer to the minimum than plain gradient descent, at the same learning rate?'
export const NOTE = 'Yes, at 0.0003 and 0.001. From 0.003 up, both diverge. Best: momentum at 0.001.'

/** Milliseconds from the start of the loop. */
export const AT = {
  type: 350,
  typed: 1150,
  press: 1400,
  run: 1550,
  converge: 6150,
  found: 7050,
  note: 7600,
  noted: 8700,
  clear: 12400,
  end: 12700,
} as const

const FIRST_RESULT = AT.run + 750
const EVERY = 250

/** When a run's result lands, and when it was queued: the next five go in as the last five finish. */
export const landsAt = (run: number) => FIRST_RESULT + EVERY * run
export function queuedAt(run: number) {
  const batch = Math.floor(run / MAX_ACTIVE)
  return (batch === 0 ? AT.run : landsAt(batch * MAX_ACTIVE - 1) - EVERY) + 100 * (run % MAX_ACTIVE)
}

export type Frame = {
  state: ExperimentState
  /** Characters typed so far. */
  question: number
  note: number
  /** The button is held while a batch of runs goes in. */
  pressed: boolean
  /** How many runs have been queued, and how many of those have finished. The next one is running. */
  queued: number
  landed: number
  /** The loop is about to start again: what's on screen fades. */
  clearing: boolean
}

const typed = (text: string, from: number, to: number, now: number) => Math.round(text.length * Math.min(1, Math.max(0, (now - from) / (to - from))))

function count(when: (run: number) => number, now: number) {
  let n = 0
  while (n < RUNS && when(n) <= now) n++
  return n
}

export function frameAt(now: number): Frame {
  return {
    state: now < AT.run ? 'idle' : now < AT.converge ? 'running' : now < AT.found ? 'converging' : 'found',
    question: typed(QUESTION, AT.type, AT.typed, now),
    note: typed(NOTE, AT.note, AT.noted, now),
    pressed: [0, 5, 10].some((first) => now >= queuedAt(first) - (AT.run - AT.press) && now < queuedAt(first + MAX_ACTIVE - 1)),
    queued: count(queuedAt, now),
    landed: count(landsAt, now),
    clearing: now >= AT.clear,
  }
}

/** The finished picture: what reduced motion shows. */
export const FINISHED_AT = AT.noted
