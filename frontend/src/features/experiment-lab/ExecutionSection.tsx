import { CircleStop, RotateCw, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useToast } from '@/components/feedback/toast-context'
import { Button } from '@/components/ui/button'
import { LineChart } from '@/components/viz/LineChart'
import { SERIES } from '@/components/viz/color'
import { ApiError } from '@/lib/api-client'
import { timeAgo } from '@/lib/format'
import { cancelRun } from './api'
import type { ExecutionInfo, Experiment, Run } from './types'
import { FAILURE_LABEL, GOAL_LABEL } from './presentation'
import { formatNumber } from './records'

type Props = {
  experiment: Experiment
  run: Run
  info: ExecutionInfo | null
  onChange: (run: Run) => void
  onRunAgain: (runId: string) => void
}

/**
 * An executed run's execution: where it is (queued, running with its progress, or how it
 * ended), what it ran with, and its log. Everything here comes from the worker; nothing
 * can be reported or edited by hand.
 */
export function ExecutionStatus({ experiment, run, info, onChange, onRunAgain }: Props) {
  const toast = useToast()
  const [cancelling, setCancelling] = useState(false)
  const execution = run.execution
  if (!execution) return null
  const template = info?.templates.find((t) => t.id === execution.template)

  async function cancel() {
    setCancelling(true)
    try {
      const updated = await cancelRun(experiment.id, run.id)
      onChange(updated)
      toast({ title: updated.status === 'cancelled' ? `${run.name} cancelled` : `Stopping ${run.name}`, tone: 'success' })
    } catch (error) {
      toast({ title: 'Couldn’t cancel the run', description: error instanceof ApiError ? error.message : String(error), tone: 'danger' })
    } finally {
      setCancelling(false)
    }
  }

  return (
    <div className="grid gap-4">
      <p className="m-0 type-body text-muted-foreground">
        From the template <span className="text-foreground">{template?.title ?? execution.template}</span> (version {execution.template_version}),
        with the parameters below.
      </p>

      {run.status === 'queued' && (
        <div className="grid gap-2">
          <p className="m-0 type-body text-foreground">
            Waiting for the worker{execution.queued_at ? `, queued ${timeAgo(execution.queued_at)}` : ''}.
          </p>
          {info && !info.worker.online && (
            <p className="m-0 flex items-start gap-2 type-meta text-warning">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>
                No worker is running. Start one from <span className="font-mono">backend/</span> with{' '}
                <code className="rounded-xs bg-muted px-1 font-mono text-foreground">{info.worker.command}</code>.
              </span>
            </p>
          )}
        </div>
      )}

      {run.status === 'running' && <Progress value={execution.progress ?? 0} stopping={execution.cancel_requested} />}

      {(run.status === 'failed' || run.status === 'cancelled') && execution.failure_code && (
        <div className="grid gap-1 rounded-sm border border-border p-3">
          <p className="m-0 flex items-center gap-2 type-body font-semibold text-foreground">
            {run.status === 'failed' && <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-destructive" />}
            {FAILURE_LABEL[execution.failure_code] ?? execution.failure_code}
          </p>
          {execution.failure_detail && <p className="m-0 type-body text-muted-foreground">{execution.failure_detail}</p>}
          {run.status === 'failed' && <p className="m-0 type-meta text-subtle-foreground">Nothing it reported was saved as a result: values from a run that didn’t finish would look complete.</p>}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(run.status === 'queued' || run.status === 'running') && (
          <Button size="sm" onClick={cancel} loading={cancelling} disabled={execution.cancel_requested}>
            <CircleStop /> {execution.cancel_requested ? 'Stopping' : 'Cancel the run'}
          </Button>
        )}
        {run.status !== 'queued' && run.status !== 'running' && template && (
          <Button size="sm" onClick={() => onRunAgain(run.id)}>
            <RotateCw /> Run again with changes
          </Button>
        )}
      </div>

      <Environment run={run} />
      {execution.logs && (
        <details className="group rounded-sm border border-border">
          <summary className="cursor-pointer rounded-sm px-3 py-2 type-meta text-muted-foreground hover:text-foreground">
            Log ({execution.logs.split('\n').length} lines)
          </summary>
          <pre className="m-0 max-h-80 overflow-auto border-t border-border bg-field px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground">
            {execution.logs}
          </pre>
        </details>
      )}
    </div>
  )
}

function Progress({ value, stopping }: { value: number; stopping: boolean }) {
  const percent = Math.round(value * 100)
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between type-meta text-muted-foreground">
        <span>{stopping ? 'Stopping' : 'Running'}</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

function Environment({ run }: { run: Run }) {
  const env = run.execution?.environment
  if (!env) return null
  const items: [string, string][] = []
  if (env.duration_seconds !== undefined) items.push(['Took', `${env.duration_seconds.toFixed(1)} s`])
  if (env.peak_memory_mb !== undefined && env.peak_memory_mb !== null) items.push(['Peak memory', `${Math.round(env.peak_memory_mb)} MB`])
  if (env.python) items.push(['Python', env.python])
  if (env.numpy) items.push(['numpy', env.numpy])
  if (env.platform) items.push(['Platform', env.platform])
  if (env.limits) items.push(['Limits', `${env.limits.wall_seconds} s, ${env.limits.cpu_seconds} s CPU, ${env.limits.memory_mb} MB`])
  return (
    <dl className="m-0 flex flex-wrap gap-x-8 gap-y-2">
      {items.map(([term, value]) => (
        <div key={term} className="grid gap-0.5">
          <dt className="type-meta text-subtle-foreground">{term}</dt>
          <dd className="m-0 type-meta text-foreground tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** An executed run's results, read-only: the final values, and a chart per curve. */
export function ExecutedResults({ experiment, run }: { experiment: Experiment; run: Run }) {
  if (run.status !== 'completed') {
    return (
      <p className="m-0 type-body text-muted-foreground">
        {run.status === 'queued' || run.status === 'running' ? 'Results are saved when the run completes.' : 'This run didn’t complete, so it has no results.'}
      </p>
    )
  }
  const goals = new Map(experiment.metrics.map((m) => [m.name, m.goal]))
  const finals = run.metrics.filter((m) => m.value !== null)
  const curves = run.metrics.filter((m) => m.points.length > 1)
  return (
    <div className="grid gap-4">
      {finals.length > 0 && (
        <table className="w-full max-w-reading border-collapse type-body">
          <thead>
            <tr className="border-b border-border text-left type-meta text-subtle-foreground">
              <th scope="col" className="py-1.5 pr-4 font-normal">
                Metric
              </th>
              <th scope="col" className="py-1.5 pr-4 text-right font-normal">
                Final value
              </th>
              <th scope="col" className="py-1.5 font-normal">
                Goal
              </th>
            </tr>
          </thead>
          <tbody>
            {finals.map((m) => {
              const goal = goals.get(m.name)
              return (
                <tr key={m.name} className="border-b border-border/60">
                  <th scope="row" className="py-1.5 pr-4 text-left font-mono text-sm font-normal text-foreground">
                    {m.name}
                  </th>
                  <td className="py-1.5 pr-4 text-right text-foreground tabular-nums">{formatNumber(m.value as number)}</td>
                  <td className="py-1.5 type-meta text-muted-foreground">{goal ? GOAL_LABEL[goal] : ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {curves.map((m) => (
        <LineChart
          key={m.name}
          title={`${m.name} by step`}
          height={170}
          xLabel="Step"
          yLabel={m.name}
          formatY={formatNumber}
          series={[{ id: m.name, label: m.name, color: SERIES[0], points: m.points.map((p) => ({ x: p.step, y: p.value })) }]}
        />
      ))}
    </div>
  )
}
