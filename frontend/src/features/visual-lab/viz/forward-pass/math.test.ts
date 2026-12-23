import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ACTIVATIONS, DEFAULT_WEIGHTS, forward, matVec, outputMap, softmax, type Weights } from './math.ts'

const close = (a: number, b: number, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`)

test('activations', () => {
  assert.equal(ACTIVATIONS.relu.f(-2), 0)
  assert.equal(ACTIVATIONS.relu.f(1.5), 1.5)
  close(ACTIVATIONS.sigmoid.f(0), 0.5)
  close(ACTIVATIONS.sigmoid.f(2) + ACTIVATIONS.sigmoid.f(-2), 1)
  close(ACTIVATIONS.tanh.f(0.7), Math.tanh(0.7))
})

test('matrix times vector', () => {
  assert.deepEqual(matVec([[1, 2], [3, 4], [5, 6]], [1, -1]), [-1, -1, -1])
})

test('softmax sums to 1, keeps order and survives huge logits', () => {
  const p = softmax([2, 1, 0])
  close(p.reduce((a, b) => a + b, 0), 1)
  assert.ok(p[0] > p[1] && p[1] > p[2])
  const big = softmax([1000, 999])
  close(big[0], 1 / (1 + Math.exp(-1)))
  assert.ok(big.every(Number.isFinite))
})

test('the forward pass by hand, with ReLU', () => {
  const w: Weights = { W1: [[1, 0], [0, 1], [1, -1]], b1: [0, -1, 0], W2: [[1, 1, 1], [0, 0, 0]], b2: [0, 0] }
  const pass = forward(w, [2, 0.5], 'relu')
  assert.deepEqual(pass.z1, [2, -0.5, 1.5])
  assert.deepEqual(pass.a1, [2, 0, 1.5]) // the second neuron is off
  assert.deepEqual(pass.z2, [3.5, 0])
  close(pass.p[0], 1 / (1 + Math.exp(-3.5)))
})

test('the default network with each activation stays a probability distribution', () => {
  for (const a of ['relu', 'sigmoid', 'tanh'] as const) {
    const { p } = forward(DEFAULT_WEIGHTS, [1, -0.5], a)
    close(p[0] + p[1], 1, 1e-12)
  }
})

test('the output map runs over the input range, top row = largest x₂', () => {
  const map = outputMap(DEFAULT_WEIGHTS, 'tanh', 5, [-2, 2])
  assert.equal(map.length, 5)
  close(map[0][0], forward(DEFAULT_WEIGHTS, [-2, 2], 'tanh').p[0])
  close(map[4][4], forward(DEFAULT_WEIGHTS, [2, -2], 'tanh').p[0])
})
