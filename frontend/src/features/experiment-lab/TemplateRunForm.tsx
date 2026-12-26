import { Cpu, RotateCcw, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useId, useState } from 'react'
import { useToast } from '@/components/feedback/toast-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { queueExecution } from './api'
import type { ExecutionInfo, Experiment, Run, Template } from './types'
import { GOAL_LABEL } from './presentation'
import { formatNumber, parseTemplateValue, templateTexts } from './records'

type Props = {
  experiment: Experiment
  info: ExecutionInfo
  /** Run again: start from this executed run's template and parameters. */
  from?: Run
  onQueued: (run: Run) => void
  onCancel: () => void
}

/**
 * Queue one of Axiom's predefined templates with parameters the user chooses. No code is
 * typed or uploaded: the template is fixed, and each parameter has the bounds the server
 * checks again. The run waits as "queued" until the worker process picks it up.
 */
export function TemplateRunForm({ experiment, info, from, onQueued, onCancel }: Props) {
  const toast = useToast()
  const id = useId()
  const initial = info.templates.find((t) => t.id === from?.execution?.template) ?? info.templates[0]
  const [template, setTemplate] = useState<Template>(initial)
  const [texts, setTexts] = useState<Record<string, string>>(() => templateTexts(initial, from))
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [sending, setSending] = useState(false)

  const fields = template.params.map((param) => ({ param, result: parseTemplateValue(param, texts[param.name] ?? '') }))
  const invalid = fields.filter((f) => !f.result.ok)

  function choose(next: Template) {
    setTemplate(next)
    setTexts(templateTexts(next, next.id === from?.execution?.template ? from : undefined))
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (invalid.length) return
    setSending(true)
    try {
      const parameters = Object.fromEntries(fields.map(({ param, result }) => [param.name, result.ok ? result.value : param.default]))
      const run = await queueExecution(experiment.id, {
        template: template.id,
        parameters,
        name: name.trim() || undefined,
        notes: notes.trim() || null,
        based_on_id: from?.id,
      })
      toast({
        title: `${run.name} queued`,
        description: info.worker.online ? 'The worker will pick it up in a moment.' : 'It will run when the worker is started.',
        tone: 'success',
      })
      onQueued(run)
    } catch (error) {
      toast({ title: 'Not queued', description: error instanceof ApiError ? error.message : String(error), tone: 'danger' })
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} aria-labelledby={`${id}-title`} className="grid gap-4 p-4 md:p-6">
      <header className="grid gap-2 rounded-md bg-card p-4 shadow-raised md:p-5">
        <h2 id={`${id}-title`} className="m-0 type-heading text-foreground">
          {from ? `Run ${from.name} again` : 'Run a template'}
        </h2>
        <p className="m-0 max-w-reading type-body text-muted-foreground">
          Axiom runs one of its own predefined experiments with the parameters you choose. You can’t supply code: each template is fixed, tested code, and every
          parameter has bounds.
        </p>
        <WorkerNotice info={info} />
      </header>

      <Section title="Template">
        <fieldset className="m-0 grid gap-1.5 border-0 p-0">
          <legend className="sr-only">Template</legend>
          {info.templates.map((t) => (
            <label
              key={t.id}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-sm border px-3 py-2.5 transition-colors',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring',
                template.id === t.id ? 'border-primary bg-primary/8' : 'border-border hover:bg-accent',
              )}
            >
              <input type="radio" name={`${id}-template`} value={t.id} checked={template.id === t.id} onChange={() => choose(t)} className="mt-1 accent-primary" />
              <span className="grid gap-0.5">
                <span className="type-body font-semibold text-foreground">{t.title}</span>
                <span className="type-meta text-muted-foreground">{t.summary}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </Section>

      <Section
        title="Parameters"
        description="Each starts at the template’s default, or at the values of the run you’re running again."
        action={
          <Button type="button" size="sm" variant="ghost" onClick={() => setTexts(templateTexts(template))}>
            <RotateCcw /> Reset to defaults
          </Button>
        }
      >
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {fields.map(({ param, result }) => {
            const inputId = `${id}-${param.name}`
            const hintId = `${inputId}-hint`
            const value = texts[param.name] ?? ''
            const setValue = (text: string) => setTexts((all) => ({ ...all, [param.name]: text }))
            return (
              <div key={param.name} className="grid content-start gap-1">
                <Label htmlFor={inputId} className="font-mono">
                  {param.name}
                </Label>
                {param.kind === 'choice' ? (
                  <NativeSelect id={inputId} value={value} onChange={(e) => setValue(e.target.value)} aria-describedby={hintId} className="w-full max-w-60">
                    {param.choices.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input
                    id={inputId}
                    inputMode={param.kind === 'int' ? 'numeric' : 'decimal'}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    aria-invalid={!result.ok || undefined}
                    aria-describedby={hintId}
                    className="h-7 max-w-60 font-mono tabular-nums"
                  />
                )}
                <p id={hintId} className="m-0 type-meta text-subtle-foreground">
                  {param.description}
                  {param.kind !== 'choice' && param.minimum !== null && param.maximum !== null && (
                    <>
                      {' '}
                      {param.kind === 'int' ? 'A whole number from' : 'From'} {formatNumber(param.minimum)} to {formatNumber(param.maximum)}.
                    </>
                  )}
                </p>
                {!result.ok && <p className="m-0 type-meta text-warning">{result.error}</p>}
              </div>
            )
          })}
        </div>
      </Section>

      <Section title="What it records" description="Values come only from the run. A run that stops early keeps its log, but no values.">
        <ul role="list" className="m-0 grid list-none gap-1.5 p-0">
          {template.metrics.map((m) => (
            <li key={m.name} className="type-body text-foreground">
              <span className="font-mono text-sm">{m.name}</span>
              <span className="text-muted-foreground">
                {' '}
                {m.curve ? 'by step' : 'final value'}
                {m.goal ? `, ${GOAL_LABEL[m.goal].toLowerCase()}` : ''}. {m.description}
              </span>
            </li>
          ))}
        </ul>
        {template.notes.length > 0 && (
          <ul role="list" className="m-0 grid list-none gap-1 p-0">
            {template.notes.map((note) => (
              <li key={note} className="type-meta text-subtle-foreground">
                {note}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Limits">
        <p className="m-0 flex max-w-reading items-start gap-2 type-body text-muted-foreground">
          <ShieldCheck aria-hidden="true" className="mt-1 size-3.5 shrink-0" />
          <span>
            Each run is a separate process with at most {info.limits.wall_seconds} s, {info.limits.cpu_seconds} s of CPU time and {info.limits.memory_mb} MB of
            memory. It can’t start other programs, and it sees none of Axiom’s settings, keys or files. A run that goes over a limit is stopped and recorded as
            failed, with the reason. You can have {info.limits.max_active_per_user} runs queued or running at once.
          </span>
        </p>
      </Section>

      <Section title="Name and notes">
        <div className="grid max-w-sm gap-1">
          <Label htmlFor={`${id}-name`}>Name</Label>
          <Input id={`${id}-name`} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="Run N" className="h-7" />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`${id}-notes`}>Notes</Label>
          <Textarea id={`${id}-notes`} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What this run is meant to show." />
        </div>
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={sending} disabled={invalid.length > 0 || !info.supported}>
          <Cpu /> Queue the run
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {invalid.length > 0 && (
          <p className="m-0 type-meta text-warning">
            Fix {invalid.length === 1 ? invalid[0].param.name : `${invalid.length} parameters`} first.
          </p>
        )}
      </div>
    </form>
  )
}

/** Whether a worker will pick the run up, and how to start one if not. */
function WorkerNotice({ info }: { info: ExecutionInfo }) {
  if (!info.supported) {
    return (
      <p className="m-0 flex items-start gap-2 type-meta text-warning">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        This copy of Axiom can’t run templates: the limits that make it safe need a Windows computer, and its server isn’t one. You can still record the results of runs you make elsewhere.
      </p>
    )
  }
  if (info.worker.online) {
    return (
      <p className="m-0 flex items-center gap-2 type-meta text-muted-foreground">
        <span aria-hidden="true" className="size-2 rounded-full bg-success" />
        The worker is running: a queued run starts within a few seconds.
      </p>
    )
  }
  return (
    <p className="m-0 flex items-start gap-2 type-meta text-warning">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span>
        No worker is running, so a queued run waits. Start one from <span className="font-mono">backend/</span> with{' '}
        <code className="rounded-xs bg-muted px-1 font-mono text-foreground">{info.worker.command}</code>.
      </span>
    </p>
  )
}

function Section({ title, description, action, children }: { title: string; description?: string; action?: React.ReactNode; children: React.ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="grid gap-3 rounded-md bg-card p-4 shadow-raised md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h3 id={id} className="m-0 type-subheading text-foreground">
            {title}
          </h3>
          {description && <p className="m-0 type-meta text-subtle-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}
