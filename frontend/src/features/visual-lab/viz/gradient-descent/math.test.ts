import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contraction, descend, eigenvalues, lossGrid, maxStableRate, nearestMinimum, SURFACES } from './math.ts'

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`)

test('every gradient matches a finite-difference estimate', () => {
  const h = 1e-6
  for (const surface of Object.values(SURFACES)) {
    for (const [x, y] of [[0.3, -0.7], [-1.2, 0.4], [1.5, 1.9]] as const) {
      const [gx, gy] = surface.grad(x, y, 7)
      close(gx, (surface.loss(x + h, y, 7) - surface.loss(x - h, y, 7)) / (2 * h), 1e-5)
      close(gy, (surface.loss(x, y + h, 7) - surface.loss(x, y - h, 7)) / (2 * h), 1e-5)
    }
  }
})

test('every Hessian matches finite differences of the gradient', () => {
  const h = 1e-5
  for (const surface of Object.values(SURFACES)) {
    const [x, y] = [0.4, 0.9]
    const [hxx, hxy, hyy] = surface.hessian(x, y, 3)
    close(hxx, (surface.grad(x + h, y, 3)[0] - surface.grad(x - h, y, 3)[0]) / (2 * h), 1e-4)
    close(hxy, (surface.grad(x, y + h, 3)[0] - surface.grad(x, y - h, 3)[0]) / (2 * h), 1e-4)
    close(hyy, (surface.grad(x, y + h, 3)[1] - surface.grad(x, y - h, 3)[1]) / (2 * h), 1e-4)
  }
})

test('the minima have zero gradient', () => {
  for (const surface of Object.values(SURFACES)) {
    for (const [x, y] of surface.minima(10)) assert.ok(Math.hypot(...surface.grad(x, y, 10)) < 1e-9, surface.id)
  }
  assert.equal(SURFACES['double-well'].minima(0).length, 2)
})

test('eigenvalues of a symmetric 2×2 matrix', () => {
  assert.deepEqual(eigenvalues([1, 0, 10]), [10, 1])
  const [a, b] = eigenvalues([802, -400, 200]) // Rosenbrock at (1, 1)
  close(a + b, 1002)
  close(a * b, 802 * 200 - 400 * 400)
})

test('on the bowl, plain descent converges just below 2/λmax and diverges just above it', () => {
  const bowl = SURFACES.bowl
  const k = 10
  const bound = maxStableRate(nearestMinimum(bowl, [0, 0], k).lambdaMax, 0)
  close(bound, 0.2)
  assert.equal(descend(bowl, [-4, 2], 0.19, 0, k, 2000).outcome, 'converged')
  assert.equal(descend(bowl, [-4, 2], 0.21, 0, k, 2000).outcome, 'diverged')
})

test('one plain step multiplies each coordinate of the bowl by (1 − ηλ)', () => {
  const run = descend(SURFACES.bowl, [-4, 2], 0.15, 0, 10, 1)
  close(run.steps[1].x, -4 * contraction(0.15, 1))
  close(run.steps[1].y, 2 * contraction(0.15, 10))
})

test('momentum widens the stable range to 2(1 + β)/λmax', () => {
  const bowl = SURFACES.bowl
  close(maxStableRate(10, 0.5), 0.3)
  assert.equal(descend(bowl, [-4, 2], 0.29, 0.5, 10, 5000).outcome, 'converged')
  assert.equal(descend(bowl, [-4, 2], 0.31, 0.5, 10, 5000).outcome, 'diverged')
})

test('loss decreases every step when the rate is small', () => {
  const { steps } = descend(SURFACES.rosenbrock, [-1.5, 2], 0.001, 0, 0, 200)
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i].loss <= steps[i - 1].loss + 1e-12, `step ${i}`)
})

test('the double well: the start decides the valley', () => {
  const left = descend(SURFACES['double-well'], [-0.5, 1], 0.1, 0, 0, 2000)
  const right = descend(SURFACES['double-well'], [0.5, 1], 0.1, 0, 0, 2000)
  assert.ok(left.steps.at(-1)!.x < -0.9 && right.steps.at(-1)!.x > 0.9)
  // The left valley is deeper (the +x/10 tilt): a local minimum isn't the global one.
  assert.ok(left.steps.at(-1)!.loss < right.steps.at(-1)!.loss)
})

test('a diverged run keeps only finite steps', () => {
  const run = descend(SURFACES.bowl, [-4, 2], 1, 0, 10)
  assert.equal(run.outcome, 'diverged')
  assert.ok(run.steps.every((s) => Number.isFinite(s.loss)))
})

test('the loss grid is row-major over the domain', () => {
  const { values } = lossGrid(SURFACES.bowl, 10, 3)
  assert.equal(values.length, 9)
  close(values[0], SURFACES.bowl.loss(-5, -5, 10))
  close(values[4], 0)
  close(values[5], SURFACES.bowl.loss(5, 0, 10))
})
