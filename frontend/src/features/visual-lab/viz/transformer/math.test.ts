import assert from 'node:assert/strict'
import { test } from 'node:test'
import { countParameters, headsDivide, layerNorm, positionalMatrix, PRESETS, shortCount, sinusoidal, type Config } from './math.ts'

const close = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`)
const preset = (id: string) => ({ positional: 'learned', tied: true, ...PRESETS.find((p) => p.id === id)!.config }) as Config

test('GPT-2 small has 124,439,808 parameters', () => {
  const c = countParameters(preset('gpt2'))
  assert.equal(c.total, 124_439_808)
  assert.equal(c.tokenEmbedding, 38_597_376) // 50257 × 768
  assert.equal(c.positionEmbedding, 786_432) // 1024 × 768
  assert.equal(c.attentionPerBlock + c.ffnPerBlock + c.normsPerBlock, 7_087_872)
})

test('GPT-2 medium has 354,823,168 parameters', () => {
  assert.equal(countParameters(preset('gpt2-medium')).total, 354_823_168)
})

test('untying adds a second vocabulary matrix; sinusoidal positions have no parameters', () => {
  const tied = countParameters(preset('gpt2'))
  const untied = countParameters({ ...preset('gpt2'), tied: false })
  assert.equal(untied.total - tied.total, 50257 * 768)
  const sin = countParameters({ ...preset('gpt2'), positional: 'sinusoidal' })
  assert.equal(sin.positionEmbedding, 0)
  assert.equal(tied.total - sin.total, 1024 * 768)
})

test('attention parameters depend on d, not on the number of heads', () => {
  assert.equal(countParameters({ ...preset('gpt2'), heads: 1 }).total, countParameters(preset('gpt2')).total)
})

test('heads must divide the width', () => {
  assert.ok(headsDivide({ dModel: 768, heads: 12 }))
  assert.ok(!headsDivide({ dModel: 768, heads: 10 }))
})

test('sinusoidal positional encoding', () => {
  assert.equal(sinusoidal(0, 0, 512), 0)
  assert.equal(sinusoidal(0, 1, 512), 1)
  close(sinusoidal(3, 0, 512), Math.sin(3))
  close(sinusoidal(3, 1, 512), Math.cos(3))
  close(sinusoidal(5, 10, 512), Math.sin(5 / 10000 ** (10 / 512)))
  close(sinusoidal(5, 11, 512), Math.cos(5 / 10000 ** (10 / 512)))
  const m = positionalMatrix(4, 6, 512)
  assert.equal(m.length, 4)
  assert.ok(m.flat().every((v) => v >= -1 && v <= 1))
})

test('layer norm gives mean 0 and variance ~1', () => {
  const { y, mean, variance } = layerNorm([2, 4, 4, 4, 5, 5, 7, 9])
  assert.equal(mean, 5)
  assert.equal(variance, 4)
  close(y.reduce((a, b) => a + b, 0) / y.length, 0, 1e-12)
  close(y.reduce((a, b) => a + b * b, 0) / y.length, 4 / (4 + 1e-5), 1e-9)
})

test('short counts', () => {
  assert.equal(shortCount(124_439_808), '124M')
  assert.equal(shortCount(1_300_000_000), '1.3B')
  assert.equal(shortCount(38_597), '38.6K')
})
