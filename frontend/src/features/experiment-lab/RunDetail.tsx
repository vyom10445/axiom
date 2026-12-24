import { Copy, Lock, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { useToast } from '@/components/feedback/toast-context'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@/lib/api-client'
import { exactDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { createRun, deleteRun, replaceMetrics, updateRun } from './api'
import type { ExecutionInfo, Experiment, MetricRecord, Parameter, ReportedStatus, Run, RunChanges } from './types'
import { ExecutedResults, ExecutionStatus } from './ExecutionSection'
import { ParameterEditor } from './ParameterEditor'
import { ORIGIN_LABEL, STATUS_HINT, STATUS_LABEL } from './presentation'
import { duration, FINISHED, fromLocalInput, isFinished, RUN_STATUSES, toLocalInput } from './records'
import { ResultsEditor } from './ResultsEditor'
import { StatusMark } from './StatusMark'

type Props = {
  experiment: Experiment
  run: Run
  onChange: (run: Run) => void
  onCreated: (run: Run) => void
  onDeleted: (runId: string) => void
  onSelect: (runId: string) => void
  /** Open the template form, starting from this executed run. */
  onRunAgain: (runId: string) => void
  info: ExecutionInfo | null
}

/**
 * One run: what it is, its status and times, its configuration, results and notes. A
 * reported run's status and results are the user's report; an executed run's come from
 * its execution and are shown read-only.
 */
export function RunDetail({ experiment, run, onChange, onCreated, onDeleted, onSelect, onRunAgain, info }: Props) {
  const toast = useToast()
  const executed = run.origin === 'executed'
  const finished = isFinished(run.status)
  const source = experiment.runs.find((r) => r.id === run.based_on_id)
  const copies = experiment.runs.filter((r) => r.based_on_id === run.id)

  /** Send a change; report a refusal in a toast. True when saved. */
  async function save(action: () => Promise<Run>, success: string): Promise<boolean> {
    try {
      onChange(await action())
      toast({ title: success, tone: 'success' })
      return true
    } catch (error) {
      toast({ title: 'Not saved', description: error instanceof ApiError ? error.message : String(error), tone: 'danger' })
      return false
    }
  }

  async function copy() {
    try {
      const created = await createRun(experiment.id, { based_on_id: run.id })
      onCreated(created)
      toast({ title: `Copied into ${created.name}`, description: 'Same configuration, planned. Change what you want to test.', tone: 'success' })
    } catch (error) {
      toast({ title: 'Couldn’t copy the run', description: error instanceof ApiError ? error.message : String(error), tone: 'danger' })
    }
  }

  return (
    <article aria-labelledby={`run-${run.id}`} className="grid gap-4 p-4 md:p-6">
      <header className="grid gap-3 rounded-md bg-card p-4 shadow-raised md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id={`run-${run.id}`} className="m-0 type-heading text-foreground">
                {run.name}
              </h2>
              <StatusMark status={run.status} />
            </div>
            <p className="m-0 type-meta text-subtle-foreground">{ORIGIN_LABEL[run.origin]}</p>
            {(source || run.based_on_id || copies.length > 0) && (
              <p className="m-0 type-meta text-subtle-foreground">
                {source ? (
                  <>
                    Copied from{' '}
                    <button type="button" className="cursor-pointer rounded-xs text-primary hover:underline" onClick={() => onSelect(source.id)}>
                      {source.name}
                    </button>
                    .{' '}
                  </>
                ) : null}
                {copies.length > 0 && (
                  <>
                    Copied into{' '}
                    {copies.map((c, i) => (
                      <span key={c.id}>
                        {i > 0 && ', '}
                        <button type="button" className="cursor-pointer rounded-xs text-primary hover:underline" onClick={() => onSelect(c.id)}>
                          {c.name}
                        </button>
                      </span>
                    ))}
                    .
                  </>
                )}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!executed && (
              <Button size="sm" onClick={copy}>
                <Copy /> Copy into a new run
              </Button>
            )}
            <DeleteRun experimentId={experiment.id} run={run} onDeleted={onDeleted} />
          </div>
        </div>
        <Times run={run} />
      </header>

      {executed ? (
        <Section title="Execution" description="Where the run is and how it ended, from the worker that ran it.">
          <ExecutionStatus experiment={experiment} run={run} info={info} onChange={onChange} onRunAgain={onRunAgain} />
        </Section>
      ) : (
      <Section title="Status" description="What happened to the run, as you report it. Axiom didn’t run it.">
        {finished ? (
          <p className="m-0 flex items-start gap-2 type-body text-muted-foreground">
            <Lock aria-hidden="true" className="mt-1 size-3.5 shrink-0" />
            <span>
              Reported {STATUS_LABEL[run.status].toLowerCase()}, so its status, times and configuration are kept as recorded. Its results, name and notes stay
              editable. To try something else, copy it into a new run.
            </span>
          </p>
        ) : (
          <ReportStatus key={run.status} run={run} onReport={(changes, label) => save(() => updateRun(experiment.id, run.id, changes), label)} />
        )}
      </Section>
      )}

      <Section
        title="Configuration"
        description={executed ? 'The parameters it ran with, in the template’s order, defaults included.' : 'The parameters this run used, in the order you list them.'}
      >
        <ParameterEditor
          key={`${run.id}-${finished}`}
          parameters={run.parameters}
          locked={finished || executed}
          onSave={(parameters: Parameter[]) => save(() => updateRun(experiment.id, run.id, { parameters }), 'Configuration saved')}
        />
      </Section>

      <Section title="Results" description={executed ? 'The values the template produced. They can’t be edited.' : 'The values the run produced, as you record them.'}>
        {executed ? (
          <ExecutedResults experiment={experiment} run={run} />
        ) : (
          <ResultsEditor
            key={`${run.id}-${run.status === 'planned'}`}
            run={run}
            defined={experiment.metrics}
            onSave={(metrics: MetricRecord[]) => save(() => replaceMetrics(experiment.id, run.id, metrics), 'Results saved')}
          />
        )}
      </Section>

      <Section title="Name and notes">
        <Details run={run} onSave={(changes) => save(() => updateRun(experiment.id, run.id, changes), 'Run saved')} />
      </Section>
    </article>
  )
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="grid gap-3 rounded-md bg-card p-4 shadow-raised md:p-5">
      <div className="grid gap-0.5">
        <h3 id={id} className="m-0 type-subheading text-foreground">
          {title}
        </h3>
        {description && <p className="m-0 type-meta text-subtle-foreground">{description}</p>}
      </div>
      {children}
    </section>
  )
}

function Times({ run }: { run: Run }) {
  const took = duration(run.started_at, run.completed_at)
  const items: [string, string][] = [[run.origin === 'executed' ? 'Queued' : 'Recorded', exactDateTime(run.execution?.queued_at ?? run.created_at)]]
  if (run.started_at) items.push(['Started', exactDateTime(run.started_at)])
  if (run.completed_at) items.push([STATUS_LABEL[run.status], exactDateTime(run.completed_at)])
  if (took) items.push(['Took', took])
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

/**
 * Report a new status, and optionally when it happened (default: now). Finishing a run
 * keeps its configuration as recorded, so that is confirmed first.
 */
function ReportStatus({ run, onReport }: { run: Run; onReport: (changes: RunChanges, label: string) => Promise<boolean> }) {
  const id = useId()
  const options = RUN_STATUSES.filter((s) => s !== run.status)
  const [status, setStatus] = useState<ReportedStatus>(options.includes('running') ? 'running' : 'completed')
  const [started, setStarted] = useState(toLocalInput(run.started_at))
  const [completed, setCompleted] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)

  const finishing = FINISHED.has(status)
  const asksStart = status === 'running' || (finishing && run.status === 'planned')
  const changes: RunChanges = { status }
  if (asksStart && started) changes.started_at = fromLocalInput(started)
  if (finishing && completed) changes.completed_at = fromLocalInput(completed)

  async function send() {
    setSending(true)
    const saved = await onReport(changes, `Reported ${STATUS_LABEL[status].toLowerCase()}`)
    setSending(false)
    if (saved) setConfirming(false)
  }

  return (
    <div className="grid gap-4">
      <fieldset className="m-0 grid gap-1.5 border-0 p-0">
        <legend className="mb-1 p-0 type-meta text-muted-foreground">Report it as</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {options.map((s) => (
            <label
              key={s}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-sm border px-3 py-2 transition-colors',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring',
                status === s ? 'border-primary bg-primary/8' : 'border-border hover:bg-accent',
              )}
            >
              <input type="radio" name={`${id}-status`} value={s} checked={status === s} onChange={() => setStatus(s)} className="mt-1 accent-primary" />
              <span className="grid">
                <span className="type-body text-foreground">{STATUS_LABEL[s]}</span>
                <span className="type-meta text-subtle-foreground">{STATUS_HINT[s]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {(asksStart || finishing) && (
        <div className="flex flex-wrap gap-4">
          {asksStart && (
            <div className="grid gap-1">
              <Label htmlFor={`${id}-started`}>Started</Label>
              <Input id={`${id}-started`} type="datetime-local" value={started} onChange={(e) => setStarted(e.target.value)} className="h-7 w-56 tabular-nums" />
            </div>
          )}
          {finishing && (
            <div className="grid gap-1">
              <Label htmlFor={`${id}-completed`}>{STATUS_LABEL[status]}</Label>
              <Input id={`${id}-completed`} type="datetime-local" value={completed} onChange={(e) => setCompleted(e.target.value)} className="h-7 w-56 tabular-nums" />
            </div>
          )}
          <p className="m-0 self-end type-meta text-subtle-foreground">
            {asksStart && finishing ? `An empty start means it isn’t known; an empty ${STATUS_LABEL[status].toLowerCase()} time means now.` : 'Empty means now.'}
          </p>
        </div>
      )}
      <div>
        {finishing ? (
          <AlertDialog open={confirming} onOpenChange={setConfirming}>
            <AlertDialogTrigger asChild>
              <Button variant="primary" size="sm">
                Report {STATUS_LABEL[status].toLowerCase()}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <div className="grid gap-2">
                <AlertDialogTitle>
                  Report {run.name} {STATUS_LABEL[status].toLowerCase()}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  A finished run keeps its status, times and configuration as recorded, so its results always describe the setup that produced them. You can still
                  record its results and edit its name and notes. To change anything else later, copy it into a new run.
                </AlertDialogDescription>
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel asChild>
                  <Button variant="ghost">Cancel</Button>
                </AlertDialogCancel>
                <Button variant="primary" loading={sending} onClick={send}>
                  Report {STATUS_LABEL[status].toLowerCase()}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          <Button variant="primary" size="sm" loading={sending} onClick={send}>
            Report {STATUS_LABEL[status].toLowerCase()}
          </Button>
        )}
      </div>
    </div>
  )
}

function Details({ run, onSave }: { run: Run; onSave: (changes: RunChanges) => Promise<boolean> }) {
  const id = useId()
  const [name, setName] = useState(run.name)
  const [notes, setNotes] = useState(run.notes ?? '')
  const [saving, setSaving] = useState(false)
  const changed = name.trim() !== run.name || (notes.trim() || null) !== run.notes
  return (
    <form
      className="grid gap-3"
      onSubmit={async (event) => {
        event.preventDefault()
        setSaving(true)
        await onSave({ name: name.trim(), notes: notes.trim() || null })
        setSaving(false)
      }}
    >
      <div className="grid max-w-sm gap-1">
        <Label htmlFor={`${id}-name`}>Name</Label>
        <Input id={`${id}-name`} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} className="h-7" />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-notes`}>Notes</Label>
        <Textarea id={`${id}-notes`} rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What you changed and why, what you saw, the commit or machine it ran on." />
      </div>
      <div>
        <Button type="submit" size="sm" loading={saving} disabled={!changed || !name.trim()}>
          Save name and notes
        </Button>
      </div>
    </form>
  )
}

function DeleteRun({ experimentId, run, onDeleted }: { experimentId: string; run: Run; onDeleted: (runId: string) => void }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <Trash2 /> Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <div className="grid gap-2">
          <AlertDialogTitle>Delete {run.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its configuration, results and notes are deleted. Runs copied from it keep their own configuration. This can’t be undone.
          </AlertDialogDescription>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="ghost">Cancel</Button>
          </AlertDialogCancel>
          <Button
            variant="destructive"
            loading={deleting}
            onClick={async () => {
              setDeleting(true)
              try {
                await deleteRun(experimentId, run.id)
                setOpen(false)
                onDeleted(run.id)
                toast({ title: `${run.name} deleted`, tone: 'success' })
              } catch (error) {
                toast({ title: 'Couldn’t delete the run', description: error instanceof ApiError ? error.message : String(error), tone: 'danger' })
              } finally {
                setDeleting(false)
              }
            }}
          >
            Delete run
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
