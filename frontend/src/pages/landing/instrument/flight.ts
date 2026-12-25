// The scroll moment: the beads leave the rings and land on the results chart.
// Pure: how far the page is scrolled goes in, where each bead is comes out. Nothing is
// remembered between calls, which is why scrolling back undoes it exactly.

const clamp = (v: number) => Math.min(1, Math.max(0, v))
/** Starts and ends at rest: a bead lifts off and settles, it doesn't bounce. */
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

/** One bead's journey takes this share of the scroll; the starts are spread over the rest. */
const JOURNEY = 0.58

/** How far along bead number `place` of `count` is, 0 to 1. The last to leave is the last to land. */
export function along(progress: number, place: number, count: number): number {
  const start = (1 - JOURNEY) * (place / (count - 1))
  return clamp((progress - start) / JOURNEY)
}

/** How many beads have landed. */
export function landedAt(progress: number, count: number): number {
  let n = 0
  while (n < count && along(progress, n, count) > 0.999) n++
  return n
}

export type Point = { x: number; y: number; r: number }

/** On the way it swings out sideways a little, each bead by its own amount. */
export function between(from: Point, to: Point, t: number, place: number): Point {
  const e = smooth(t)
  const bow = Math.sin(Math.PI * e) * (place % 2 ? 1 : -1) * (14 + (place % 5) * 9)
  return { x: from.x + (to.x - from.x) * e + bow, y: from.y + (to.y - from.y) * e, r: from.r + (to.r - from.r) * e }
}

/** The instrument itself lies down and is gone by the middle of the scroll. */
export const fadeAt = (progress: number) => 1 - smooth(clamp((progress - 0.08) / 0.5))
export const tiltAt = (progress: number) => smooth(clamp(progress / 0.5))
