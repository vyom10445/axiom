import { LineChart } from '@/components/viz/LineChart'
import { SERIES } from '@/components/viz/color'
import runs from './recorded/runs.json'

const series = runs.map((run, i) => ({ id: run.label, label: run.label, color: SERIES[i], points: run.points }))

/** Three recorded runs of the Experiment Lab's gradient-descent template, on the app's chart. */
export default function RunsDemo() {
  return <LineChart title="Loss of three optimizers on the Rosenbrock function" series={series} xLabel="step" yLabel="loss" yScale="log" height={320} />
}
