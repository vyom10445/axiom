import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip } from '@/components/ui/tooltip'
import { LineChart } from '@/components/viz/LineChart'
import { SERIES } from '@/components/viz/color'
import type { MetricGoal, MetricRecord, Run } from './types'
import { formatCurve, formatNumber, metricNames, parseCurve } from './records'
import { GOAL_LABEL } from './presentation'

type Row = { name: string; value: string; curve: string; custom: boolean }

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

/**
 * A run's results as the user reports them: a final value per metric and, optionally, its
 * curve (values by step), pasted as `step,value` lines. Saved as a whole: what's left empty
 * is removed. Nothing is computed or filled in.
 */
export function ResultsEditor({ run, defined, onSave }: { run: Run; defined: MetricGoal[]; onSave: (metrics: MetricRecord[]) => Promise<boolean> }) {
  const recorded = new Map(run.metrics.map((m) => [m.name, m]))
  const initial: Row[] = metricNames(defined, [run]).map((name) => {
    const m = recorded.get(name)
    return { name, value: m?.value === null || m?.value === undefined ? '' : String(m.value), curve: m ? formatCurve(m.points) : '', custom: !defined.some((d) => d.name === name) }
  })
  const [rows, setRows] = useState<Row[]>(initial)
  const [saving, setSaving] = useState(false)

  if (run.status === 'planned') {
    return (
      <p className="m-0 type-body text-muted-foreground">
        A planned run hasn’t produced results. Report it running or finished above, then record what it produced.
      </p>
    )
  }

  const parsed = rows.map((row) => ({ row, curve: parseCurve(row.curve), valueOk: !row.value.trim() || NUMBER.test(row.value.trim()) }))
  const names = rows.map((r) => r.name.trim()).filter(Boolean)
  const duplicate = names.find((n, i) => names.indexOf(n) !== i)
  const badValue = parsed.find((p) => !p.valueOk)
  const badCurve = parsed.find((p) => p.curve.errors.length > 0)
  const unnamed = parsed.some((p) => !p.row.name.trim() && (p.row.value.trim() || p.curve.points.length))
  const problem = duplicate
    ? `“${duplicate}” is listed twice.`
    : unnamed
      ? 'Every value needs a metric name.'
      : badValue
        ? `“${badValue.row.value}” isn’t a number (${badValue.row.name || 'a metric'}).`
        : badCurve
          ? `Fix the curve of ${badCurve.row.name || 'a metric'} first.`
          : null

  const next: MetricRecord[] = parsed
    .filter((p) => p.row.name.trim() && (p.row.value.trim() || p.curve.points.length))
    .map((p) => ({ name: p.row.name.trim(), value: p.row.value.trim() ? Number(p.row.value) : null, points: p.curve.points }))
  const sorted = [...next].sort((a, b) => a.name.localeCompare(b.name))
  const changed = JSON.stringify(sorted) !== JSON.stringify(run.metrics)
  const setRow = (index: number, row: Partial<Row>) => setRows((all) => all.map((r, i) => (i === index ? { ...r, ...row } : r)))
  const goals = new Map(defined.map((d) => [d.name, d.goal]))

  return (
    <div className="grid gap-4">
      <ul role="list" className="m-0 grid list-none gap-4 p-0">
        {parsed.map(({ row, curve, valueOk }, index) => {
          const goal = goals.get(row.name)
          return (
            <li key={index} className="grid gap-2 border-b border-border pb-4 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-end gap-3">
                <div className="grid min-w-0 flex-1 gap-1">
                  {row.custom ? (
                    <Input aria-label={`Metric ${index + 1} name`} value={row.name} maxLength={100} placeholder="metric name" className="h-7 font-mono" onChange={(e) => setRow(index, { name: e.target.value })} />
                  ) : (
                    <span className="font-mono text-sm text-foreground">{row.name}</span>
                  )}
                  {goal && <span className="type-meta text-subtle-foreground">{GOAL_LABEL[goal]}</span>}
                </div>
                <div className="grid w-36 gap-1">
                  <label htmlFor={`final-${run.id}-${index}`} className="type-meta text-muted-foreground">
                    Final value
                  </label>
                  <Input
                    id={`final-${run.id}-${index}`}
                    inputMode="decimal"
                    value={row.value}
                    aria-invalid={!valueOk || undefined}
                    className="h-7 font-mono tabular-nums"
                    onChange={(e) => setRow(index, { value: e.target.value })}
                  />
                </div>
                {row.custom && (
                  <Tooltip label="Remove this metric">
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove metric ${row.name || index + 1}`} onClick={() => setRows((all) => all.filter((_, i) => i !== index))}>
                      <X />
                    </Button>
                  </Tooltip>
                )}
              </div>
              <details className="group" open={curve.points.length > 0 || undefined}>
                <summary className="cursor-pointer rounded-xs type-meta text-primary hover:underline">
                  {curve.points.length ? `Curve: ${curve.points.length} points, steps ${curve.points[0].step} to ${curve.points.at(-1)!.step}` : 'Add a curve'}
                </summary>
                <div className="mt-2 grid gap-2">
                  <label htmlFor={`curve-${run.id}-${index}`} className="type-meta text-muted-foreground">
                    One <code className="font-mono">step,value</code> per line, for example from a training log or a CSV export. A header line is skipped.
                  </label>
                  <Textarea id={`curve-${run.id}-${index}`} rows={4} spellCheck={false} value={row.curve} className="font-mono text-sm" onChange={(e) => setRow(index, { curve: e.target.value })} />
                  {curve.errors.length > 0 && (
                    <ul role="list" className="m-0 grid list-none gap-0.5 p-0 type-meta text-warning">
                      {curve.errors.slice(0, 3).map((e) => (
                        <li key={e.line}>
                          Line {e.line} ({e.text}): {e.reason}
                        </li>
                      ))}
                      {curve.errors.length > 3 && <li>and {curve.errors.length - 3} more</li>}
                    </ul>
                  )}
                  {curve.points.length > 1 && (
                    <LineChart
                      title={`${row.name || 'Metric'} by step, as entered`}
                      height={150}
                      xLabel="Step"
                      yLabel={row.name || 'Value'}
                      formatY={formatNumber}
                      series={[{ id: 'curve', label: row.name || 'Value', color: SERIES[0], points: curve.points.map((p) => ({ x: p.step, y: p.value })) }]}
                    />
                  )}
                </div>
              </details>
            </li>
          )
        })}
      </ul>
      <div>
        <Button variant="ghost" size="sm" onClick={() => setRows((all) => [...all, { name: '', value: '', curve: '', custom: true }])}>
          <Plus /> Add another metric
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
        <Button
          variant="primary"
          size="sm"
          loading={saving}
          disabled={!changed || !!problem}
          onClick={async () => {
            setSaving(true)
            await onSave(next)
            setSaving(false)
          }}
        >
          Save results
        </Button>
        {problem && <p className="m-0 type-meta text-warning">{problem}</p>}
        {!problem && changed && <p className="m-0 type-meta text-subtle-foreground">Unsaved changes. Empty metrics are removed when saved.</p>}
      </div>
    </div>
  )
}
