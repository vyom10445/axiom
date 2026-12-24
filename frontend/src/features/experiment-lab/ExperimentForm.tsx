import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api-client'
import type { ExperimentFields, Goal, PaperOption, WorkspaceOption } from './api'
import { GOAL_LABEL } from './presentation'

type Props = {
  initial: ExperimentFields
  papers: PaperOption[]
  workspaces: WorkspaceOption[]
  submitLabel: string
  onSubmit: (fields: ExperimentFields) => Promise<void>
  onCancel?: () => void
}

const text = (value: string) => value.trim() || null

/**
 * The experiment's design: what is tested, how, on what, and the metrics it is judged by.
 * Used to create one and to edit one. Runs and results are recorded on the experiment's page.
 */
export function ExperimentForm({ initial, papers, workspaces, submitLabel, onSubmit, onCancel }: Props) {
  const id = useId()
  const [fields, setFields] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)
  const set = <K extends keyof ExperimentFields>(key: K, value: ExperimentFields[K]) => setFields((f) => ({ ...f, [key]: value }))

  const metrics = fields.metrics
  const names = metrics.map((m) => m.name.trim()).filter(Boolean)
  const duplicate = names.find((n, i) => names.indexOf(n) !== i)
  const problem = !fields.name.trim() ? 'Give the experiment a name.' : duplicate ? `The metric “${duplicate}” is listed twice.` : null

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (problem) return
    setSaving(true)
    setFailure(null)
    try {
      await onSubmit({
        ...fields,
        name: fields.name.trim(),
        description: text(fields.description ?? ''),
        hypothesis: text(fields.hypothesis ?? ''),
        method: text(fields.method ?? ''),
        dataset: text(fields.dataset ?? ''),
        dataset_details: text(fields.dataset_details ?? ''),
        metrics: metrics.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim(), goal: m.goal })),
      })
    } catch (error) {
      setFailure(error instanceof ApiError ? error : new ApiError(String(error), 0))
    } finally {
      setSaving(false)
    }
  }

  const field = (key: 'hypothesis' | 'description' | 'dataset_details', label: string, hint: string, rows = 2) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      <Textarea id={`${id}-${key}`} rows={rows} value={fields[key] ?? ''} onChange={(e) => set(key, e.target.value)} aria-describedby={`${id}-${key}-hint`} />
      <p id={`${id}-${key}-hint`} className="m-0 type-meta text-subtle-foreground">
        {hint}
      </p>
    </div>
  )

  return (
    <form onSubmit={submit} className="grid gap-6" noValidate>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-name`}>Name</Label>
        <Input id={`${id}-name`} value={fields.name} maxLength={200} onChange={(e) => set('name', e.target.value)} placeholder="Warmup length ablation" autoFocus />
      </div>
      {field('hypothesis', 'Hypothesis', 'What you expect to happen, and why. A run’s results are read against it.')}
      {field('description', 'Description', 'Anything else: the setup, the baseline, what’s held fixed.', 3)}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-method`}>Model or method</Label>
          <Input id={`${id}-method`} value={fields.method ?? ''} maxLength={300} onChange={(e) => set('method', e.target.value)} placeholder="Transformer encoder" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-dataset`}>Dataset</Label>
          <Input id={`${id}-dataset`} value={fields.dataset ?? ''} maxLength={300} onChange={(e) => set('dataset', e.target.value)} placeholder="IWSLT14 de-en" />
        </div>
      </div>
      {field('dataset_details', 'Dataset details', 'Version, splits, size, preprocessing: what someone would need to use the same data.')}

      <fieldset className="m-0 grid gap-2 border-0 p-0">
        <legend className="mb-1 p-0 type-subheading text-foreground">Metrics it’s judged by</legend>
        <p className="m-0 type-meta text-subtle-foreground">Each run records values for these. Saying which direction is better lets a comparison name the best run.</p>
        <ul role="list" className="m-0 grid list-none gap-2 p-0">
          {metrics.map((metric, index) => (
            <li key={index} className="flex items-center gap-2">
              <Input
                aria-label={`Metric ${index + 1}`}
                value={metric.name}
                maxLength={100}
                placeholder={index === 0 ? 'BLEU' : 'Metric'}
                className="min-w-0 flex-1 font-mono"
                onChange={(e) => set('metrics', metrics.map((m, i) => (i === index ? { ...m, name: e.target.value } : m)))}
              />
              <NativeSelect
                aria-label={`Which direction is better for metric ${index + 1}`}
                value={metric.goal ?? ''}
                className="w-44"
                onChange={(e) => set('metrics', metrics.map((m, i) => (i === index ? { ...m, goal: (e.target.value || null) as Goal | null } : m)))}
              >
                <option value="higher">{GOAL_LABEL.higher}</option>
                <option value="lower">{GOAL_LABEL.lower}</option>
                <option value="">Neither</option>
              </NativeSelect>
              <Tooltip label="Remove this metric">
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove metric ${index + 1}`} onClick={() => set('metrics', metrics.filter((_, i) => i !== index))}>
                  <X />
                </Button>
              </Tooltip>
            </li>
          ))}
        </ul>
        <div>
          <Button type="button" variant="ghost" size="sm" onClick={() => set('metrics', [...metrics, { name: '', goal: null }])}>
            <Plus /> Add a metric
          </Button>
        </div>
      </fieldset>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-paper`}>Paper</Label>
          <NativeSelect id={`${id}-paper`} value={fields.paper_id ?? ''} onChange={(e) => set('paper_id', e.target.value || null)}>
            <option value="">None</option>
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
                {p.publication_year ? ` (${p.publication_year})` : ''}
              </option>
            ))}
          </NativeSelect>
          <p className="m-0 type-meta text-subtle-foreground">The paper it reproduces or builds on, from your Library.</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-workspace`}>Workspace</Label>
          <NativeSelect id={`${id}-workspace`} value={fields.workspace_id ?? ''} onChange={(e) => set('workspace_id', e.target.value || null)}>
            <option value="">None</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {failure && <ErrorNotice title="Couldn't save the experiment" error={failure} size="sm" />}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={saving} disabled={!!problem}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {problem && fields.name && <p className="m-0 type-meta text-warning">{problem}</p>}
      </div>
    </form>
  )
}
