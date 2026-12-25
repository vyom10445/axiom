import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { angleOf, beadAngle, DIALS, ticksOf } from './dials.ts'

type Run = { parameters: Record<string, string | number> }
const runs = JSON.parse(readFileSync(new URL('../recorded/sweep.json', import.meta.url), 'utf8')) as Run[]

test('every recorded setting is an engraved tick', () => {
  for (const { parameters } of runs) for (const dial of DIALS) assert.ok((ticksOf(dial) as unknown[]).includes(parameters[dial.name]), `${dial.name} ${parameters[dial.name]}`)
})

test('only the optimizer and learning-rate rings have anywhere to turn', () => {
  const values = (name: string) => new Set(runs.map((r) => r.parameters[name])).size
  assert.deepEqual(DIALS.map((d) => values(d.name)), [3, 5, 1, 1, 1])
})

test('a decade is the same turn everywhere on the log ring, and no scale closes on itself', () => {
  const lr = DIALS[1]
  assert.ok(Math.abs(angleOf(lr, 1e-3) - angleOf(lr, 1e-4) - (angleOf(lr, 1) - angleOf(lr, 1e-1))) < 1e-9)
  for (const dial of DIALS) for (const tick of ticksOf(dial)) assert.ok(angleOf(dial, tick) >= 0 && angleOf(dial, tick) < Math.PI * 2 - 0.2)
})

test('fifteen beads, none touching', () => {
  const rates = [...new Set(runs.map((r) => Number(r.parameters.learning_rate)))]
  const angles = runs.map((r) => beadAngle(String(r.parameters.optimizer), Number(r.parameters.learning_rate), rates)).sort((a, b) => a - b)
  for (let i = 1; i < angles.length; i++) assert.ok(angles[i] - angles[i - 1] > 0.1)
})
