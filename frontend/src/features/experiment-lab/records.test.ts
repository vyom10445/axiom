import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MetricRecord, Parameter, Run, RunStatus, Template, TemplateParam } from './types.ts'
import {
  compareMetric,
  hasStarted,
  isActive,
  parseTemplateValue,
  RUN_STATUSES,
  templateTexts,
  duration,
  formatCurve,
  formatNumber,
  formatParameterValue,
  fromLocalInput,
  metricNames,
  parameterTable,
  parseCurve,
  parseParameterLines,
  parseParameterValue,
  runsWithCurve,
  toLocalInput,
} from './records.ts'

function run(name: string, parameters: Parameter[] = [], metrics: MetricRecord[] = [], status: RunStatus = 'completed'): Run {
  return {
    id: `id-${name}`,
    experiment_id: 'e',
    based_on_id: null,
    name,
    status,
    parameters,
    notes: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    started_at: null,
    completed_at: null,
    metrics,
    origin: 'reported',
    execution: null,
  }
}
const metric = (name: string, value: number | null, points: [number, number][] = []): MetricRecord => ({
  name,
  value,
  points: points.map(([step, v]) => ({ step, value: v })),
})

test('parameter values keep their type, and quotes keep text that looks like a number', () => {
  assert.equal(parseParameterValue(' 0.0005 '), 0.0005)
  assert.equal(parseParameterValue('4000'), 4000)
  assert.equal(parseParameterValue('1e-3'), 0.001)
  assert.equal(parseParameterValue('true'), true)
  assert.equal(parseParameterValue('False'), 'False') // only the JSON spellings are booleans
  assert.equal(parseParameterValue('adamw'), 'adamw')
  assert.equal(parseParameterValue('"3"'), '3')
  assert.equal(parseParameterValue('v1.2'), 'v1.2')
  // Too large to store exactly: kept as text rather than rounded.
  assert.equal(parseParameterValue('12345678901234567890'), '12345678901234567890')
})

test('formatting a value parses back to the same value and type', () => {
  for (const value of [0.0005, 4000, true, false, 'adamw', '3', 'true', '']) {
    assert.deepEqual(parseParameterValue(formatParameterValue(value)), value, String(value))
  }
  assert.equal(formatParameterValue('3'), '"3"')
})

test('a pasted curve: header, separators, sorting', () => {
  const { points, errors } = parseCurve('step,loss\n200, 2.1\n100\t3.4\n\n300 1.9\n')
  assert.deepEqual(errors, [])
  assert.deepEqual(points, [
    { step: 100, value: 3.4 },
    { step: 200, value: 2.1 },
    { step: 300, value: 1.9 },
  ])
  assert.equal(formatCurve(points), '100,3.4\n200,2.1\n300,1.9')
})

test('a pasted curve reports the lines it can’t read, by line number', () => {
  const { points, errors } = parseCurve('1,0.5\n1,0.4\n2.5,0.3\n-1,0.2\nloss\n3,0.1')
  assert.deepEqual(points, [
    { step: 1, value: 0.5 },
    { step: 3, value: 0.1 },
  ])
  assert.deepEqual(
    errors.map((e) => [e.line, e.reason]),
    [
      [2, 'Step 1 appears twice'],
      [3, 'A step is a whole number, 0 or more'],
      [4, 'A step is a whole number, 0 or more'],
      [5, 'Expected a step and a value'], // a header only counts before any data
    ],
  )
})

test('numbers read cleanly', () => {
  assert.equal(formatNumber(27.300000000000001), '27.3')
  assert.equal(formatNumber(0.123456789), '0.123457')
  assert.equal(formatNumber(0), '0')
  assert.equal(formatNumber(0.00002), '2e-5')
  assert.equal(formatNumber(12500000), '1.25e+7')
})

test('the parameter table marks what differs, types included', () => {
  const rows = parameterTable([
    run('A', [
      { name: 'lr', value: 0.001 },
      { name: 'seed', value: 1 },
    ]),
    run('B', [
      { name: 'seed', value: 1 },
      { name: 'lr', value: 0.01 },
      { name: 'warmup', value: 4000 },
    ]),
    run('C', [
      { name: 'lr', value: 0.001 },
      { name: 'seed', value: '1' },
    ]),
  ])
  assert.deepEqual(
    rows.map((r) => [r.name, r.differs]),
    [
      ['lr', true],
      ['seed', true], // 1 and "1" are different values
      ['warmup', true], // missing from A and C
    ],
  )
  assert.deepEqual(rows[2].values, [undefined, 4000, undefined])
  const same = parameterTable([run('A', [{ name: 'seed', value: 1 }]), run('B', [{ name: 'seed', value: 1 }])])
  assert.equal(same[0].differs, false)
})

test('metrics: the experiment’s first, in its order, then others by name', () => {
  const runs = [run('A', [], [metric('zeta', 1), metric('BLEU', 2)]), run('B', [], [metric('alpha', 1)])]
  assert.deepEqual(
    metricNames(
      [
        { name: 'loss', goal: 'lower' },
        { name: 'BLEU', goal: 'higher' },
      ],
      runs,
    ),
    ['loss', 'BLEU', 'alpha', 'zeta'],
  )
})

test('best needs a goal and two different recorded values; ties share it', () => {
  const runs = [run('A', [], [metric('BLEU', 27.3)]), run('B', [], [metric('BLEU', 28.4)]), run('C', [], [metric('BLEU', 28.4)]), run('D')]
  const higher = compareMetric(runs, 'BLEU', 'higher')
  assert.deepEqual(higher.best, ['id-B', 'id-C'])
  assert.deepEqual(higher.missing, ['D'])
  assert.deepEqual([higher.min, higher.max], [27.3, 28.4])
  assert.deepEqual(compareMetric(runs, 'BLEU', 'lower').best, ['id-A'])
  assert.equal(compareMetric(runs, 'BLEU', null).best, null)
  assert.equal(compareMetric(runs.slice(0, 1), 'BLEU', 'higher').best, null) // one value: nothing to beat
  assert.equal(compareMetric([run('A', [], [metric('x', 1)]), run('B', [], [metric('x', 1)])], 'x', 'higher').best, null)
})

test('a curve alone isn’t a final value', () => {
  const runs = [run('A', [], [metric('loss', null, [[1, 2]])]), run('B', [], [metric('loss', 1.5)])]
  const loss = compareMetric(runs, 'loss', 'lower')
  assert.deepEqual(loss.missing, ['A'])
  assert.equal(loss.best, null)
  assert.deepEqual(
    runsWithCurve(runs, 'loss').map((r) => r.name),
    ['A'],
  )
})

test('durations from reported times', () => {
  assert.equal(duration('2026-12-01T10:00:00Z', '2026-12-01T13:12:00Z'), '3 h 12 min')
  assert.equal(duration('2026-12-01T10:00:00Z', '2026-12-01T10:00:45Z'), '45 s')
  assert.equal(duration('2026-12-01T10:00:00Z', '2026-12-04T10:00:00Z'), '3 days')
  assert.equal(duration(null, '2026-12-01T10:00:00Z'), null)
})

test('datetime-local values round-trip through ISO times', () => {
  const iso = '2026-12-01T10:30:00.000Z'
  assert.equal(fromLocalInput(toLocalInput(iso)), iso)
  assert.equal(fromLocalInput(''), null)
})

test('pasted parameters: config lines, flags and comments', () => {
  const { parameters, errors } = parseParameterLines(
    ['# training', 'lr = 0.0005', 'optimizer: adamw  # the default', '--warmup_steps 4000', '--fp16', '-seed=7', 'just words', 'lr=0.001'].join('\n'),
  )
  assert.deepEqual(parameters, [
    { name: 'optimizer', value: 'adamw' },
    { name: 'warmup_steps', value: 4000 },
    { name: 'fp16', value: true },
    { name: 'seed', value: 7 },
    { name: 'lr', value: 0.001 }, // given twice: the last value, in its last place
  ])
  assert.deepEqual(errors, [{ line: 7, text: 'just words' }])
})

// --- execution (Session 4.8) ---------------------------------------------------------

const lr: TemplateParam = { name: 'learning_rate', kind: 'float', default: 0.01, description: '', minimum: 1e-5, maximum: 1, choices: [], log: true }
const steps: TemplateParam = { name: 'steps', kind: 'int', default: 1000, description: '', minimum: 10, maximum: 5000, choices: [], log: false }
const optimizer: TemplateParam = { name: 'optimizer', kind: 'choice', default: 'adam', description: '', minimum: null, maximum: null, choices: ['sgd', 'adam'], log: false }

test('template values are checked like the server checks them', () => {
  assert.deepEqual(parseTemplateValue(lr, ' 0.1 '), { ok: true, value: 0.1 })
  assert.deepEqual(parseTemplateValue(lr, '1e-3'), { ok: true, value: 0.001 })
  assert.equal(parseTemplateValue(lr, '2').ok, false)
  assert.equal(parseTemplateValue(lr, 'fast').ok, false)
  assert.equal(parseTemplateValue(lr, 'NaN').ok, false)
  assert.deepEqual(parseTemplateValue(steps, '200'), { ok: true, value: 200 })
  assert.deepEqual(parseTemplateValue(steps, '20.5'), { ok: false, error: 'Enter a whole number.' })
  assert.deepEqual(parseTemplateValue(steps, '5'), { ok: false, error: 'Between 10 and 5000.' })
  assert.deepEqual(parseTemplateValue(optimizer, 'sgd'), { ok: true, value: 'sgd' })
  assert.equal(parseTemplateValue(optimizer, 'lbfgs').ok, false)
})

test('the form starts from the defaults, or from the run being run again', () => {
  const template: Template = { id: 'gd', version: 1, title: '', summary: '', params: [lr, steps, optimizer], metrics: [], notes: [] }
  assert.deepEqual(templateTexts(template), { learning_rate: '0.01', steps: '1000', optimizer: 'adam' })
  const run = { parameters: [{ name: 'steps', value: 250 }, { name: 'optimizer', value: 'sgd' }] } as Run
  assert.deepEqual(templateTexts(template, run), { learning_rate: '0.01', steps: '250', optimizer: 'sgd' })
})

test('queued runs are active and not started', () => {
  assert.equal(isActive('queued'), true)
  assert.equal(isActive('running'), true)
  assert.equal(isActive('completed'), false)
  assert.equal(hasStarted('queued'), false)
  assert.equal(hasStarted('planned'), false)
  assert.equal(hasStarted('failed'), true)
  assert.equal(RUN_STATUSES.includes('queued' as never), false)
})
