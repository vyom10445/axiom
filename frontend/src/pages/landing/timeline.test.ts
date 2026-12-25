import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { AT, FINISHED_AT, frameAt, landsAt, MAX_ACTIVE, NOTE, QUESTION, queuedAt, RUNS } from './timeline.ts'

const every = (ms: number) => Array.from({ length: Math.floor(AT.end / ms) }, (_, i) => frameAt(i * ms))

test('the states come in order, once each', () => {
  const states = every(10).map((f) => f.state)
  assert.deepEqual(states.filter((s, i) => s !== states[i - 1]), ['idle', 'running', 'converging', 'found'])
})

test('nothing is undone within a loop', () => {
  const frames = every(10)
  for (const key of ['question', 'note', 'queued', 'landed'] as const) {
    for (let i = 1; i < frames.length; i++) assert.ok(frames[i][key] >= frames[i - 1][key], key)
  }
})

test('every effect follows its cause', () => {
  assert.equal(frameAt(AT.press).question, QUESTION.length)
  assert.equal(frameAt(AT.run - 1).queued, 0)
  for (let run = 0; run < RUNS; run += MAX_ACTIVE) assert.ok(frameAt(queuedAt(run) - 1).pressed, `press before run ${run}`)
  for (let run = 0; run < RUNS; run++) assert.ok(landsAt(run) - queuedAt(run) >= 250, `run ${run}`)
  assert.equal(frameAt(AT.converge).landed, RUNS)
  assert.equal(frameAt(AT.found).note, 0)
})

test('never more runs at once than the app allows', () => {
  assert.equal(Math.max(...every(10).map((f) => f.queued - f.landed)), MAX_ACTIVE)
})

test('the result is on screen for at least three seconds', () => {
  assert.equal(frameAt(FINISHED_AT).note, NOTE.length)
  assert.ok(AT.clear - AT.noted >= 3000)
})

test('the note is true of the recorded runs', () => {
  type Run = { parameters: { optimizer: string; learning_rate: number }; final_loss: number | null; diverged: boolean }
  const runs = JSON.parse(readFileSync(new URL('./recorded/sweep.json', import.meta.url), 'utf8')) as Run[]
  assert.equal(runs.length, RUNS)
  const at = (optimizer: string, rate: number) => runs.find((r) => r.parameters.optimizer === optimizer && r.parameters.learning_rate === rate)!
  for (const rate of [0.0003, 0.001]) assert.ok(at('momentum', rate).final_loss! < at('sgd', rate).final_loss!)
  for (const rate of [0.003, 0.01, 0.05]) assert.ok(at('momentum', rate).diverged && at('sgd', rate).diverged)
  const best = runs.filter((r) => r.final_loss !== null).sort((a, b) => a.final_loss! - b.final_loss!)[0]
  assert.equal(best, at('momentum', 0.001))
})
