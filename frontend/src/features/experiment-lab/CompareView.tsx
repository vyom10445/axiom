import { GitCompareArrows } from 'lucide-react'
import { useId, useState } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { BarList } from '@/components/viz/BarList'
import { SERIES } from '@/components/viz/color'
import { LineChart } from '@/components/viz/LineChart'
import { NumbersTable } from '@/components/viz/NumbersTable'
import { cn } from '@/lib/utils'
import type { Experiment, Run } from './types'
import { compareMetric, formatNumber, formatParameterValue, MAX_CURVE_RUNS, metricNames, parameterTable, runsWithCurve } from './records'
import { GOAL_LABEL } from './presentation'
import { StatusMark } from './StatusMark'

/**
 * Recorded runs side by side: how their configurations differ, their final values per
 * metric, and their curves. Only recorded values are shown; "best" is the best recorded
 * value by the metric's goal, never a judgement of significance.
 */
export function CompareView({ experiment, runs }: { experiment: Experiment; runs: Run[] }) {
  if (runs.length < 2) {
    return (
      <div className="p-4 md:p-6">
        <EmptyState
          icon={GitCompareArrows}
          size="sm"
          title="Choose two or more runs"
          description={
            experiment.runs.length < 2
              ? 'A comparison needs at least two runs. Record another run, or copy one and change what you want to test.'
              : 'Tick the runs to compare in the list. Their configurations, final values and curves are shown side by side.'
          }
        />
      </div>
    )
  }
  const goals = new Map(experiment.metrics.map((m) => [m.name, m.goal]))
  const names = metricNames(experiment.metrics, runs)
  return (
    <div className="grid gap-4 p-4 md:p-6">
      <p className="m-0 max-w-reading type-meta text-subtle-foreground">
        Comparing {runs.length} runs by what you recorded. A difference between single runs can come from the change you made or from chance (seeds, data order,
        hardware): repeat a run to tell them apart.
      </p>
      <Configurations runs={runs} />
      <section aria-labelledby="final-values" className="grid gap-3 rounded-md bg-card p-4 shadow-raised md:p-5">
        <h2 id="final-values" className="m-0 type-subheading text-foreground">
          Final values
        </h2>
        {names.length === 0 ? (
          <p className="m-0 type-body text-muted-foreground">No metrics are defined or recorded yet.</p>
        ) : (
          <div className="grid gap-6 xl:grid-cols-2">
            {names.map((name) => (
              <MetricBars key={name} runs={runs} name={name} goal={goals.get(name) ?? null} />
            ))}
          </div>
        )}
      </section>
      <Curves runs={runs} names={names} />
    </div>
  )
}

function Configurations({ runs }: { runs: Run[] }) {
  const id = useId()
  const rows = parameterTable(runs)
  const differing = rows.filter((r) => r.differs).length
  const [onlyDiffering, setOnlyDiffering] = useState(rows.length > 8 && differing > 0)
  const shown = onlyDiffering ? rows.filter((r) => r.differs) : rows
  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-3 rounded-md bg-card p-4 shadow-raised md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id={`${id}-title`} className="m-0 type-subheading text-foreground">
          Configuration
        </h2>
        <p className="m-0 type-meta text-muted-foreground">
          {rows.length === 0 ? 'No parameters recorded' : differing === 0 ? 'Every parameter is the same' : `${differing} of ${rows.length} parameters differ`}
        </p>
      </div>
      {rows.length > 0 && (
        <>
          {differing > 0 && differing < rows.length && (
            <label className="flex w-fit cursor-pointer items-center gap-2 type-meta text-foreground">
              <input type="checkbox" checked={onlyDiffering} onChange={(e) => setOnlyDiffering(e.target.checked)} className="accent-primary" />
              Only parameters that differ
            </label>
          )}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse type-body">
              <caption className="sr-only">Parameters of the compared runs; differing rows are marked</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className="py-2 pr-4 text-left type-meta font-semibold text-muted-foreground">
                    Parameter
                  </th>
                  {runs.map((run) => (
                    <th key={run.id} scope="col" className="px-3 py-2 text-left align-bottom">
                      <span className="grid justify-items-start gap-1">
                        <span className="type-meta font-semibold text-foreground">{run.name}</span>
                        <StatusMark status={run.status} />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.name} className={cn('border-b border-border last:border-0', row.differs && 'bg-primary/6')}>
                    <th scope="row" className={cn('py-1.5 pr-4 text-left font-mono text-sm font-normal', row.differs ? 'border-l-2 border-primary pl-2 text-foreground' : 'pl-2.5 text-muted-foreground')}>
                      {row.name}
                      {row.differs && <span className="ml-2 font-sans type-meta text-primary">differs</span>}
                    </th>
                    {row.values.map((value, i) => (
                      <td key={runs[i].id} className="px-3 py-1.5 font-mono text-sm text-foreground tabular-nums">
                        {value === undefined ? <span className="font-sans type-meta text-subtle-foreground">not set</span> : formatParameterValue(value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

function MetricBars({ runs, name, goal }: { runs: Run[]; name: string; goal: 'higher' | 'lower' | null }) {
  const result = compareMetric(runs, name, goal)
  const best = new Set(result.best ?? [])
  const bestRuns = result.entries.filter((e) => best.has(e.runId))
  return (
    <div className="grid content-start gap-2">
      <div className="grid gap-0.5">
        <h3 className="m-0 font-mono text-sm text-foreground">{name}</h3>
        <p className="m-0 type-meta text-subtle-foreground">
          {goal ? GOAL_LABEL[goal] : 'No direction set, so no run is marked best'}
          {bestRuns.length > 0 && `. Best recorded: ${bestRuns.map((e) => e.runName).join(' and ')} (${formatNumber(bestRuns[0].value)})`}
        </p>
      </div>
      {result.entries.length === 0 ? (
        <p className="m-0 type-body text-muted-foreground">No final value recorded in these runs.</p>
      ) : result.min >= 0 ? (
        <BarList
          title={`${name}: final value per run`}
          valueLabel={name}
          max={result.max || 1}
          format={formatNumber}
          bars={result.entries.map((e) => ({ id: e.runId, label: e.runName, value: e.value, emphasis: best.has(e.runId), note: best.has(e.runId) ? `${e.runName}: best recorded` : e.runName }))}
        />
      ) : (
        // Bars need a zero to start from; with negative values, the numbers alone are clearer.
        <NumbersTable caption={`${name}: final value per run`} summary="Show the values" columns={['Run', name]} rows={result.entries.map((e) => [e.runName, formatNumber(e.value)])} />
      )}
      {result.missing.length > 0 && <p className="m-0 type-meta text-subtle-foreground">No final value: {result.missing.join(', ')}.</p>}
    </div>
  )
}

/**
 * Curves of up to three runs per chart (the palette's three colors). A run keeps its color
 * while others are switched: colors follow the run, not its position in the list.
 */
function Curves({ runs, names }: { runs: Run[]; names: string[] }) {
  const withCurves = names.map((name) => ({ name, runs: runsWithCurve(runs, name) })).filter((m) => m.runs.length > 0)
  const curveRuns = runs.filter((run) => withCurves.some((m) => m.runs.includes(run)))
  const [slots, setSlots] = useState<(string | null)[]>(() => {
    const first = curveRuns.slice(0, MAX_CURVE_RUNS).map((r) => r.id)
    return [...first, ...Array(MAX_CURVE_RUNS - first.length).fill(null)]
  })
  if (withCurves.length === 0) return null

  // Runs removed from the comparison leave their slot.
  const live = slots.map((id) => (id && curveRuns.some((r) => r.id === id) ? id : null))
  const shown = live.filter((id): id is string => id !== null)
  const toggle = (runId: string) => {
    if (live.includes(runId)) setSlots(live.map((id) => (id === runId ? null : id)))
    else {
      const free = live.indexOf(null)
      if (free >= 0) setSlots(live.map((id, i) => (i === free ? runId : id)))
    }
  }

  return (
    <section aria-labelledby="curves" className="grid gap-4 rounded-md bg-card p-4 shadow-raised md:p-5">
      <div className="grid gap-1">
        <h2 id="curves" className="m-0 type-subheading text-foreground">
          Curves
        </h2>
        <p className="m-0 type-meta text-subtle-foreground">
          {curveRuns.length > MAX_CURVE_RUNS ? `Up to ${MAX_CURVE_RUNS} runs at a time. Choose which:` : 'Values by step, as recorded.'}
        </p>
      </div>
      {curveRuns.length > MAX_CURVE_RUNS && (
        <fieldset className="m-0 flex flex-wrap gap-x-4 gap-y-1.5 border-0 p-0">
          <legend className="sr-only">Runs shown in the curves</legend>
          {curveRuns.map((run) => {
            const checked = live.includes(run.id)
            return (
              <label key={run.id} className={cn('flex cursor-pointer items-center gap-2 type-meta', !checked && shown.length >= MAX_CURVE_RUNS ? 'text-subtle-foreground' : 'text-foreground')}>
                <input type="checkbox" checked={checked} disabled={!checked && shown.length >= MAX_CURVE_RUNS} onChange={() => toggle(run.id)} className="accent-primary" />
                {run.name}
              </label>
            )
          })}
        </fieldset>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        {withCurves.map(({ name, runs: metricRuns }) => {
          const series = live.flatMap((id, slot) => {
            const run = metricRuns.find((r) => r.id === id)
            const metric = run?.metrics.find((m) => m.name === name)
            return run && metric ? [{ id: run.id, label: run.name, color: SERIES[slot], points: metric.points.map((p) => ({ x: p.step, y: p.value })) }] : []
          })
          const left = metricRuns.filter((r) => !live.includes(r.id)).map((r) => r.name)
          return (
            <div key={name} className="grid content-start gap-1">
              <h3 className="m-0 font-mono text-sm text-foreground">{name}</h3>
              {series.length > 0 ? (
                <LineChart title={`${name} by step`} height={190} xLabel="Step" yLabel={name} formatY={formatNumber} series={series} />
              ) : (
                <p className="m-0 type-body text-muted-foreground">None of the chosen runs recorded this curve.</p>
              )}
              {left.length > 0 && <p className="m-0 type-meta text-subtle-foreground">Also recorded, not shown: {left.join(', ')}.</p>}
            </div>
          )
        })}
      </div>
    </section>
  )
}
