import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaults, formatParam, fromSlider, isDefault, normalizeNumber, type NumberParam, parseParams, serializeParams, toSlider } from './params.ts'

const rate: NumberParam = { kind: 'number', label: 'Learning rate', min: 0.0001, max: 1, step: 0.0001, default: 0.1, scale: 'log', digits: 2 }
const beta: NumberParam = { kind: 'number', label: 'Momentum', min: 0, max: 0.99, step: 0.01, default: 0 }
const specs = {
  rate,
  beta,
  surface: { kind: 'choice', label: 'Surface', options: [{ value: 'bowl', label: 'Bowl' }, { value: 'valley', label: 'Valley' }], default: 'bowl' },
  mask: { kind: 'toggle', label: 'Mask', default: false },
} as const

test('missing values are the defaults', () => {
  assert.deepEqual(parseParams(specs, new URLSearchParams('')), { rate: 0.1, beta: 0, surface: 'bowl', mask: false })
  assert.deepEqual(defaults(specs), { rate: 0.1, beta: 0, surface: 'bowl', mask: false })
})

test('a URL is untrusted: out of range is clamped, junk falls back', () => {
  const values = parseParams(specs, new URLSearchParams('rate=50&beta=-3&surface=../../etc&mask=yes'))
  assert.deepEqual(values, { rate: 1, beta: 0, surface: 'bowl', mask: false })
  assert.equal(parseParams(specs, new URLSearchParams('rate=NaN')).rate, 0.1)
  assert.equal(parseParams(specs, new URLSearchParams('rate=Infinity')).rate, 0.1)
})

test('linear values snap to the step without floating-point noise', () => {
  assert.equal(normalizeNumber(beta, 0.304), 0.3)
  assert.equal(normalizeNumber(beta, 0.1 + 0.2), 0.3)
  assert.equal(normalizeNumber(beta, 0.995), 0.99)
})

test('log values keep significant digits', () => {
  assert.equal(normalizeNumber(rate, 0.012345), 0.012)
  assert.equal(formatParam(rate, 0.012), '0.012')
})

test('only changed values are written; other keys survive', () => {
  const next = serializeParams(specs, { rate: 0.1, beta: 0.9, surface: 'valley', mask: true }, new URLSearchParams('stage=retrieve&rate=0.5'))
  assert.equal(next.toString(), 'stage=retrieve&beta=0.9&surface=valley&mask=1')
  assert.deepEqual(parseParams(specs, next), { rate: 0.1, beta: 0.9, surface: 'valley', mask: true })
})

test('isDefault', () => {
  assert.ok(isDefault(specs, defaults(specs)))
  assert.ok(!isDefault(specs, { ...defaults(specs), mask: true }))
})

test('a log slider maps exponents evenly and round-trips', () => {
  assert.equal(toSlider(rate, 0.0001), 0)
  assert.equal(toSlider(rate, 1), 1000)
  assert.equal(toSlider(rate, 0.01), 500)
  assert.equal(fromSlider(rate, 500), 0.01)
  assert.equal(fromSlider(rate, 750), 0.1)
})
