// The page's experiment: fifteen runs of the Experiment Lab's gradient-descent template,
// executed one by one in its sandbox (recorded/sweep.json). Everything shown about them
// comes from here; "best" is found with the app's own compareMetric.

import { compareMetric, formatNumber, parameterTable } from '@/features/experiment-lab/records'
import type { Run } from '@/features/experiment-lab/types'
import recorded from './recorded/sweep.json'

type Recorded = {
  id: string
  parameters: Record<string, string | number>
  diverged: boolean
  final_loss: number | null
  log: string[]
  loss: [step: number, loss: number][]
}

export const OPTIMIZERS = [
  { id: 'sgd', name: 'Plain' },
  { id: 'momentum', name: 'Momentum' },
  { id: 'adam', name: 'Adam' },
] as const

export type SweepRun = Recorded & { name: string; optimizer: string; learningRate: number }

export const SWEEP: SweepRun[] = (recorded as unknown as Recorded[]).map((run) => {
  const optimizer = String(run.parameters.optimizer)
  const learningRate = Number(run.parameters.learning_rate)
  return { ...run, optimizer, learningRate, name: `${OPTIMIZERS.find((o) => o.id === optimizer)?.name}, ${learningRate}` }
})

export const LEARNING_RATES = [...new Set(SWEEP.map((r) => r.learningRate))]
export const FINISHED = SWEEP.filter((r) => r.final_loss !== null).sort((a, b) => a.final_loss! - b.final_loss!)
export const DIVERGED = SWEEP.filter((r) => r.diverged)

/** The same runs in the shape the Experiment Lab's own functions take. */
const asRun = (r: SweepRun) =>
  ({
    id: r.id,
    name: r.name,
    parameters: Object.entries(r.parameters).map(([name, value]) => ({ name, value })),
    metrics: r.final_loss === null ? [] : [{ name: 'final_loss', value: r.final_loss, points: [] }],
  }) as unknown as Run

const comparison = compareMetric(SWEEP.map(asRun), 'final_loss', 'lower')
export const BEST = SWEEP.find((r) => comparison.best?.includes(r.id))!

/** The settings in which a run differs from the best one. */
export const differencesFromBest = (run: SweepRun) => parameterTable([asRun(run), asRun(BEST)]).filter((row) => row.differs)

/** Brighter is better: a finished run's place among the finished, from 1 (best) to 0.35. */
export const brightness = (run: SweepRun) => 1 - (FINISHED.indexOf(run) / (FINISHED.length - 1)) * 0.65

/** The order in which beads land on the chart: as they ran, with the best kept for last. */
export const LANDING_ORDER = [...SWEEP.filter((r) => r !== BEST), BEST]

/** The best run of each optimizer: the last three standing while the results are compared. */
export const FRONT_RUNNERS = OPTIMIZERS.map((o) => FINISHED.find((r) => r.optimizer === o.id)!)

/** Short enough for a table cell; the app's own format shows more digits. */
export const formatLoss = (v: number) => (v >= 1e4 || v < 1e-2 ? v.toExponential(1).replace('e+', 'e') : formatNumber(Number(v.toPrecision(3))))
