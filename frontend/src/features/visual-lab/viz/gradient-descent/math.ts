// Gradient descent on two-parameter loss surfaces. Every point the visualization draws is
// an iterate computed here: the animation only reveals them one at a time.

export type Vec = readonly [number, number]

export type Surface = {
  id: SurfaceId
  name: string
  /** The loss, as TeX. */
  tex: string
  loss: (x: number, y: number, k: number) => number
  grad: (x: number, y: number, k: number) => Vec
  hessian: (x: number, y: number, k: number) => readonly [number, number, number] // [xx, xy, yy]
  /** The minima, to measure curvature where the descent ends up. */
  minima: (k: number) => Vec[]
  domain: { x: Vec; y: Vec }
}

export type SurfaceId = 'bowl' | 'double-well' | 'rosenbrock'

/** k is the bowl's stretch (its condition number); the other surfaces ignore it. */
export const SURFACES: Record<SurfaceId, Surface> = {
  bowl: {
    id: 'bowl',
    name: 'Stretched bowl',
    tex: String.raw`L(x, y) = \tfrac{1}{2}\left(x^2 + k\,y^2\right)`,
    loss: (x, y, k) => 0.5 * (x * x + k * y * y),
    grad: (x, y, k) => [x, k * y],
    hessian: (_x, _y, k) => [1, 0, k],
    minima: () => [[0, 0]],
    domain: { x: [-5, 5], y: [-5, 5] },
  },
  'double-well': {
    id: 'double-well',
    name: 'Two valleys',
    tex: String.raw`L(x, y) = \tfrac{1}{4}x^4 - \tfrac{1}{2}x^2 + \tfrac{1}{10}x + \tfrac{1}{2}y^2`,
    loss: (x, y) => x ** 4 / 4 - x ** 2 / 2 + x / 10 + y ** 2 / 2,
    grad: (x, y) => [x ** 3 - x + 0.1, y],
    hessian: (x) => [3 * x * x - 1, 0, 1],
    // Roots of x³ − x + 0.1 = 0 outside the hump: the two minima (found numerically).
    minima: () => [[newton((x) => x ** 3 - x + 0.1, (x) => 3 * x * x - 1, -1), 0], [newton((x) => x ** 3 - x + 0.1, (x) => 3 * x * x - 1, 1), 0]],
    domain: { x: [-2, 2], y: [-2, 2] },
  },
  rosenbrock: {
    id: 'rosenbrock',
    name: 'Curved valley (Rosenbrock)',
    tex: String.raw`L(x, y) = (1 - x)^2 + 100\,(y - x^2)^2`,
    loss: (x, y) => (1 - x) ** 2 + 100 * (y - x * x) ** 2,
    grad: (x, y) => [-2 * (1 - x) - 400 * x * (y - x * x), 200 * (y - x * x)],
    hessian: (x, y) => [2 - 400 * (y - x * x) + 800 * x * x, -400 * x, 200],
    minima: () => [[1, 1]],
    domain: { x: [-2, 2], y: [-1, 3] },
  },
}

function newton(f: (x: number) => number, df: (x: number) => number, x0: number): number {
  let x = x0
  for (let i = 0; i < 50; i++) x -= f(x) / df(x)
  return x
}

/** The eigenvalues of a symmetric 2×2 matrix [[a, b], [b, c]], largest first. */
export function eigenvalues([a, b, c]: readonly [number, number, number]): [number, number] {
  const mean = (a + c) / 2
  const r = Math.hypot((a - c) / 2, b)
  return [mean + r, mean - r]
}

export type Step = { x: number; y: number; loss: number; gradNorm: number }
export type Outcome = 'converged' | 'diverged' | 'running'
export type Run = { steps: Step[]; outcome: Outcome }

export const MAX_STEPS = 300
export const GRAD_TOL = 1e-6
/** Past this the iterate has left any useful region: call it diverged. */
export const DIVERGE_LOSS = 1e8

/**
 * Gradient descent with (heavy-ball) momentum:
 *   v ← β v − η ∇L(θ),  θ ← θ + v.
 * β = 0 is plain gradient descent. Stops when the gradient is ~0, when the loss explodes,
 * or after MAX_STEPS.
 */
export function descend(surface: Surface, start: Vec, rate: number, momentum: number, k: number, maxSteps = MAX_STEPS): Run {
  let [x, y] = start
  let [vx, vy] = [0, 0]
  const at = (px: number, py: number): Step => {
    const [gx, gy] = surface.grad(px, py, k)
    return { x: px, y: py, loss: surface.loss(px, py, k), gradNorm: Math.hypot(gx, gy) }
  }
  const steps: Step[] = [at(x, y)]
  for (let t = 0; t < maxSteps; t++) {
    const current = steps[steps.length - 1]
    if (current.gradNorm < GRAD_TOL) return { steps, outcome: 'converged' }
    const [gx, gy] = surface.grad(x, y, k)
    vx = momentum * vx - rate * gx
    vy = momentum * vy - rate * gy
    x += vx
    y += vy
    const next = at(x, y)
    if (!Number.isFinite(next.loss) || next.loss > DIVERGE_LOSS) {
      return { steps, outcome: 'diverged' }
    }
    steps.push(next)
  }
  const last = steps[steps.length - 1]
  return { steps, outcome: last.gradNorm < GRAD_TOL ? 'converged' : 'running' }
}

/**
 * The stability bound near a minimum with curvature λ_max (the largest Hessian eigenvalue):
 * on a quadratic, heavy-ball momentum converges iff 0 < η λ < 2 (1 + β), with 0 ≤ β < 1.
 * Plain gradient descent (β = 0) needs η < 2 / λ_max.
 */
export function maxStableRate(lambdaMax: number, momentum: number): number {
  return (2 * (1 + momentum)) / lambdaMax
}

/** Along a direction of curvature λ, one plain step multiplies the error by (1 − η λ). */
export function contraction(rate: number, lambda: number): number {
  return 1 - rate * lambda
}

/** The minimum nearest a point, and its curvature. */
export function nearestMinimum(surface: Surface, point: Vec, k: number): { at: Vec; lambdaMax: number; lambdaMin: number } {
  const minima = surface.minima(k)
  const at = minima.reduce((best, m) => (Math.hypot(m[0] - point[0], m[1] - point[1]) < Math.hypot(best[0] - point[0], best[1] - point[1]) ? m : best))
  const [lambdaMax, lambdaMin] = eigenvalues(surface.hessian(at[0], at[1], k))
  return { at, lambdaMax, lambdaMin }
}

/** Loss values on a grid, for contours: row-major, `n × n`, x fastest. */
export function lossGrid(surface: Surface, k: number, n: number): { values: number[]; n: number } {
  const [x0, x1] = surface.domain.x
  const [y0, y1] = surface.domain.y
  const values: number[] = new Array(n * n)
  for (let j = 0; j < n; j++) {
    const y = y0 + ((y1 - y0) * j) / (n - 1)
    for (let i = 0; i < n; i++) values[j * n + i] = surface.loss(x0 + ((x1 - x0) * i) / (n - 1), y, k)
  }
  return { values, n }
}
