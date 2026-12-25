import { SERIES } from '@/components/viz/color'
import { LineChart, type LineSeries } from '@/components/viz/LineChart'
import { BEST, type SweepRun } from './sweep'

const points = (run: SweepRun) => run.loss.map(([x, y]) => ({ x, y }))

/**
 * One run's loss on the app's own chart, with the best run beside it. A run that diverged
 * lasted under eight steps, so it is drawn alone: on the best run's 1000 it would be a speck.
 */
export default function RunCurve({ run }: { run: SweepRun }) {
  const compared = !run.diverged && run !== BEST
  const series: LineSeries[] = [{ id: run.id, label: run.name, color: SERIES[0], points: points(run) }]
  if (compared) series.push({ id: BEST.id, label: `${BEST.name} (best)`, color: SERIES[1], points: points(BEST) })
  return <LineChart title={`Loss by step: ${series.map((s) => s.label).join(' and ')}`} series={series} xLabel="step" yLabel="loss" yScale="log" height={170} />
}
