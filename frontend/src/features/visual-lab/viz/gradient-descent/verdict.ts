import { GRAD_TOL, MAX_STEPS, type SurfaceId } from './math.ts'

export const fmt = (v: number, d = 3) => (Math.abs(v) >= 1e4 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(2) : v.toFixed(d))

/** What a descent did and why, in words, from its computed outcome and curvatures. */
export function describe(outcome: string, steps: number, rate: number, momentum: number, limit: number, lambdaMax: number, lambdaMin: number, startMax: number, surface: SurfaceId) {
  if (outcome === 'diverged') {
    return rate >= limit
      ? { tone: 'danger' as const, title: `Diverged after ${steps} steps.`, body: `η = ${fmt(rate, 4)} is above the limit ${fmt(limit, 4)}: along the steepest direction (λ = ${fmt(lambdaMax, 1)}) each step overshoots further than the last, so the loss grows.` }
      : { tone: 'danger' as const, title: `Diverged after ${steps} steps.`, body: `η is below the limit at the minimum, but the start is far steeper (λ = ${fmt(startMax, 1)} there): the first steps overshoot before the descent reaches gentler ground.` }
  }
  if (outcome === 'converged') {
    const zigzag = momentum === 0 && rate * lambdaMax > 1
    return {
      tone: 'success' as const,
      title: `Converged in ${steps} steps.`,
      body: zigzag
        ? `ηλmax = ${fmt(rate * lambdaMax, 2)} is between 1 and 2, so each step overshoots the valley floor and comes back from the other side: the zigzag. It still shrinks, because |1 − ηλ| < 1.`
        : surface === 'double-well'
          ? 'This is the minimum nearest the start. It is a minimum, but not necessarily the lowest one.'
          : `The gradient’s length fell below ${GRAD_TOL.toExponential(0)}.`,
    }
  }
  return {
    tone: 'warning' as const,
    title: `Still descending after ${MAX_STEPS} steps.`,
    body:
      momentum === 0
        ? `It’s stable, but along the flattest direction (λ = ${fmt(lambdaMin, 2)}) each step only keeps ${fmt(Math.abs(1 - rate * lambdaMin), 4)} of the distance. A larger η, or momentum, would get there sooner.`
        : 'It’s stable but slow here: try a larger η or a different momentum.',
  }
}
