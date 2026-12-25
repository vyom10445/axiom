import assert from 'node:assert/strict'
import { test } from 'node:test'
import { along, between, fadeAt, landedAt, tiltAt } from './flight.ts'

const COUNT = 15
const steps = Array.from({ length: 401 }, (_, i) => i / 400)

test('at the top every bead is on its ring, at the end every bead is on the chart', () => {
  const [from, to] = [{ x: 3, y: 4, r: 6 }, { x: 300, y: 900, r: 4 }]
  for (let i = 0; i < COUNT; i++) {
    assert.deepEqual(between(from, to, along(0, i, COUNT), i), from)
    const end = between(from, to, along(1, i, COUNT), i)
    for (const key of ['x', 'y', 'r'] as const) assert.ok(Math.abs(end[key] - to[key]) < 1e-9)
  }
  assert.deepEqual([landedAt(0, COUNT), landedAt(1, COUNT)], [0, COUNT])
  assert.deepEqual([fadeAt(0), tiltAt(0), fadeAt(1), tiltAt(1)], [1, 0, 0, 1])
})

test('beads only move forward as the page scrolls down, and land one after another', () => {
  for (let i = 0; i < COUNT; i++) for (let s = 1; s < steps.length; s++) assert.ok(along(steps[s], i, COUNT) >= along(steps[s - 1], i, COUNT))
  for (let i = 1; i < COUNT; i++) for (const s of steps) assert.ok(along(s, i, COUNT) <= along(s, i - 1, COUNT))
})

test('the last bead, the best run, lands alone', () => {
  const before = steps.findLast((s) => landedAt(s, COUNT) < COUNT)!
  assert.equal(landedAt(before, COUNT), COUNT - 1)
})

test('no bead jumps: a small scroll is a small move', () => {
  const [from, to] = [{ x: 0, y: 0, r: 6 }, { x: 0, y: 1000, r: 4 }]
  for (let i = 0; i < COUNT; i++)
    for (let s = 1; s < steps.length; s++) assert.ok(Math.abs(between(from, to, along(steps[s], i, COUNT), i).y - between(from, to, along(steps[s - 1], i, COUNT), i).y) < 12)
})
