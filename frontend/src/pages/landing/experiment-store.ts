import { useEffect, useSyncExternalStore } from 'react'
import { AT, FINISHED_AT, type Frame, frameAt } from './timeline'

/*
 * The page's one experiment. The live demo and the instrument in the hero read the same
 * store, so the two can never disagree. It is a clock and the frame for its time.
 *
 * The clock runs only while something that shows the experiment is on screen and the visitor
 * hasn't paused it. It counts frames' real durations, not a start time, so scrolling away and
 * back carries on where it stopped.
 */
export type ExperimentSnapshot = Frame & {
  paused: boolean
  /** While the beads travel from the instrument to the chart: how many have landed. Otherwise null. */
  arrived: number | null
}

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

// With reduced motion it opens finished and still; the button can still play it.
let elapsed: number = reduced.matches ? FINISHED_AT : 0
let snapshot: ExperimentSnapshot = { ...frameAt(elapsed), paused: reduced.matches, arrived: null }
let request = 0
let last = 0
const listeners = new Set<() => void>()
const onScreen = new Set<object>()

/** Tells React only when something visible changed: about 200 times a loop, not 760. */
function update(paused = snapshot.paused, arrived = snapshot.arrived) {
  const next = { ...frameAt(elapsed), paused, arrived }
  if ((Object.keys(next) as (keyof ExperimentSnapshot)[]).every((key) => next[key] === snapshot[key])) return
  snapshot = next
  listeners.forEach((listener) => listener())
}

function tick(now: number) {
  // A long gap (a hidden tab, a slow frame) counts as one short step, so nothing is skipped.
  elapsed = (elapsed + Math.min(now - last, 100)) % AT.end
  last = now
  update()
  request = requestAnimationFrame(tick)
}

function runOrStop() {
  const should = onScreen.size > 0 && !snapshot.paused && snapshot.arrived === null
  if (should && !request) {
    last = performance.now()
    request = requestAnimationFrame(tick)
  } else if (!should && request) {
    cancelAnimationFrame(request)
    request = 0
  }
}

export function setPaused(paused: boolean) {
  update(paused)
  runOrStop()
}

/**
 * The scroll moment. While the beads are between the instrument and the chart the experiment
 * stands finished, at the start of its hold, so what lands is the real result. When they are
 * home, at either end, the clock goes on from there.
 */
export function setTravel(arrived: number | null) {
  if (arrived === snapshot.arrived) return
  if (snapshot.arrived === null) elapsed = FINISHED_AT
  update(snapshot.paused, arrived)
  runOrStop()
}

reduced.addEventListener('change', () => {
  if (reduced.matches) elapsed = FINISHED_AT
  setPaused(reduced.matches)
})

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** For code outside React: the instrument's drawing loop. */
export const getExperiment = Object.assign(() => snapshot, { subscribe })

export const useExperiment = () => useSyncExternalStore(subscribe, () => snapshot)

/** Lets the experiment run while this element is on screen: 40% of it, or 40% of a small screen. */
export function usePlayWhileVisible(ref: React.RefObject<Element | null>, ready = true) {
  useEffect(() => {
    const element = ref.current
    if (!element || !ready) return
    const viewer = {}
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1]
        const visible = entry.intersectionRatio >= 0.4 || entry.intersectionRect.height >= window.innerHeight * 0.4
        if (visible) onScreen.add(viewer)
        else onScreen.delete(viewer)
        runOrStop()
      },
      { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
    )
    observer.observe(element)
    return () => {
      observer.disconnect()
      onScreen.delete(viewer)
      runOrStop()
    }
  }, [ref, ready])
}
