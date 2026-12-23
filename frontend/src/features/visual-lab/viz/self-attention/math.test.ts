import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attend, embed, HEADS, SENTENCES, softmax, tokenize } from './math.ts'

const close = (a: number, b: number, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`)
const opts = { scaled: true, causal: false, sharpness: 1 }
const argmax = (row: number[]) => row.indexOf(Math.max(...row))

test('every preset sentence has toy embeddings', () => {
  for (const s of Object.values(SENTENCES)) assert.equal(embed(tokenize(s)).length, tokenize(s).length)
  assert.throws(() => embed(['zebra']))
})

test('each row of attention weights is a distribution', () => {
  for (const head of Object.values(HEADS)) {
    for (const causal of [false, true]) {
      const a = attend(embed(tokenize(SENTENCES.cat)), head, { ...opts, causal })
      for (const row of a.weights) {
        close(row.reduce((x, y) => x + y, 0), 1)
        assert.ok(row.every((w) => w >= 0))
      }
    }
  }
})

test('scores are q·k / √d_k; without scaling, q·k', () => {
  const X = embed(tokenize(SENTENCES.cat))
  const a = attend(X, HEADS.reference, opts)
  const b = attend(X, HEADS.reference, { ...opts, scaled: false })
  close(a.scores[7][1], a.dots[7][1] / Math.sqrt(2))
  close(b.scores[7][1], b.dots[7][1])
  assert.equal(a.dk, 2)
})

test('the causal mask gives future tokens exactly zero weight', () => {
  const a = attend(embed(tokenize(SENTENCES.cat)), HEADS.reference, { ...opts, causal: true })
  a.weights.forEach((row, i) => row.forEach((w, j) => j > i && assert.equal(w, 0)))
  assert.deepEqual(a.weights[0], [1, ...Array(a.weights.length - 1).fill(0)])
})

test('the output is the weighted sum of the value vectors', () => {
  const a = attend(embed(tokenize(SENTENCES.robot)), HEADS.reference, opts)
  for (let d = 0; d < 3; d++) close(a.output[7][d], a.weights[7].reduce((s, w, j) => s + w * a.V[j][d], 0))
})

test('the pronoun head: "it" attends most to the agent noun', () => {
  const cat = tokenize(SENTENCES.cat)
  assert.equal(cat[argmax(attend(embed(cat), HEADS.reference, opts).weights[cat.indexOf('it')])], 'cat')
  const robot = tokenize(SENTENCES.robot)
  assert.equal(robot[argmax(attend(embed(robot), HEADS.reference, opts).weights[robot.indexOf('it')])], 'robot')
})

test('the subject head: the verb attends most to its subject', () => {
  const cat = tokenize(SENTENCES.cat)
  assert.equal(cat[argmax(attend(embed(cat), HEADS.subject, opts).weights[cat.indexOf('sat')])], 'cat')
})

test('a zero query (untrained head, or s = 0) spreads attention evenly', () => {
  const X = embed(tokenize(SENTENCES.cat))
  for (const row of attend(X, HEADS.none, opts).weights) for (const w of row) close(w, 1 / X.length)
  for (const w of attend(X, HEADS.reference, { ...opts, sharpness: 0 }).weights[7]) close(w, 1 / X.length)
})

test('a larger query scale concentrates attention', () => {
  const X = embed(tokenize(SENTENCES.cat))
  const peak = (s: number) => Math.max(...attend(X, HEADS.reference, { ...opts, sharpness: s }).weights[7])
  assert.ok(peak(0.5) < peak(1) && peak(1) < peak(3))
})

test('softmax ignores masked entries', () => {
  assert.deepEqual(softmax([0, -Infinity]), [1, 0])
})
