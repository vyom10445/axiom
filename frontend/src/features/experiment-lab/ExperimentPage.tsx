import { Cpu, FlaskConical, Info, Pencil, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { getModule } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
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
import { Segmented } from '@/components/ui/segmented'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ConsoleLayout } from '@/layouts/ConsoleLayout'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { ApiError } from '@/lib/api-client'
import { timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  createRun,
  deleteExperiment,
  type ExecutionInfo,
  type Experiment,
  getExecutionInfo,
  getExperiment,
  listPapers,
  listWorkspaces,
  type Run,
  updateExperiment,
} from './api'
import { CompareView } from './CompareView'
import { ExperimentForm } from './ExperimentForm'
import { GOAL_LABEL, plural } from './presentation'
import { formatNumber, hasStarted, isActive } from './records'
import { RunDetail } from './RunDetail'
import { StatusMark } from './StatusMark'
import { TemplateRunForm } from './TemplateRunForm'

const module = getModule('experiment-lab')

/** How often the page refreshes while a run is queued or running (and the worker's status). */
const POLL_MS = 1500

/**
 * /experiment-lab/:experimentId?run=&view=compare&compare=a,b: one experiment in the console
 * archetype. The ledger lists its runs; the main pane shows the selected run, the
 * comparison of the ticked ones, or the template form (`view=run-template&from=`).
 * Selection and view live in the URL.
 */
export function ExperimentPage() {
  const { experimentId = '' } = useParams()
  const fetcher = useCallback((signal: AbortSignal) => getExperiment(experimentId, signal), [experimentId])
  const query = useApiQuery(fetcher)
  useDocumentTitle(query.status === 'success' ? query.data.name : module.name)

  if (query.status === 'loading') {
    return (
      <DocumentLayout>
        <div aria-hidden="true" className="grid gap-3">
          <span className="skeleton h-8 w-1/2" />
          <span className="skeleton h-4 w-2/3" />
        </div>
        <span className="sr-only" role="status">
          Loading the experiment
        </span>
      </DocumentLayout>
    )
  }
  if (query.status === 'error') {
    return (
      <DocumentLayout>
        {query.error.status === 404 ? (
          <EmptyState
            icon={FlaskConical}
            title="This experiment doesn’t exist"
            description="It may have been deleted, or the link is wrong."
            actions={
              <Button asChild size="sm">
                <Link to="/experiment-lab">See all experiments</Link>
              </Button>
            }
          />
        ) : (
          <ErrorNotice title="Couldn't load the experiment" error={query.error} onRetry={query.reload} />
        )}
      </DocumentLayout>
    )
  }
  return <Console experiment={query.data} setExperiment={query.setData} />
}

function Console({ experiment, setExperiment }: { experiment: Experiment; setExperiment: (update: (current: Experiment) => Experiment) => void }) {
  const [params, setParams] = useSearchParams()
  const toast = useToast()
  const runs = experiment.runs
  const viewParam = params.get('view')
  const view = viewParam === 'compare' ? 'compare' : viewParam === 'run-template' ? 'run-template' : 'runs'
  const selectedId = params.get('run')
  const selected = runs.find((r) => r.id === selectedId) ?? runs.at(-1) ?? null
  const compareParam = params.get('compare')
  // By default, every run that has started; the user ticks and unticks from there.
  const compared = compareParam !== null ? runs.filter((r) => compareParam.split(',').includes(r.id)) : runs.filter((r) => hasStarted(r.status))
  const runAgain = runs.find((r) => r.id === params.get('from') && r.origin === 'executed')

  const info = useApiQuery(getExecutionInfo)
  const setInfo = info.setData
  const active = runs.some((r) => isActive(r.status))
  const watching = active || view === 'run-template'
  // While a run is queued or running, refresh the experiment (its status, progress and,
  // at the end, results) and the worker's status. Nothing polls when nothing can change.
  useEffect(() => {
    if (!watching) return
    const controller = new AbortController()
    const timer = window.setInterval(async () => {
      try {
        const [fresh, freshInfo] = await Promise.all([active ? getExperiment(experiment.id, controller.signal) : null, getExecutionInfo(controller.signal)])
        if (fresh) setExperiment(() => fresh)
        setInfo(() => freshInfo)
      } catch {
        // A missed refresh is retried on the next tick; the page keeps what it has.
      }
    }, POLL_MS)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [watching, active, experiment.id, setExperiment, setInfo])

  // The router's updater sees the last render's params; build from the live URL instead.
  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { replace: true, preventScrollReset: true })
  }

  const replaceRun = (run: Run) => setExperiment((e) => ({ ...e, runs: e.runs.map((r) => (r.id === run.id ? run : r)) }))
  const addRun = (run: Run) => {
    setExperiment((e) => ({ ...e, runs: [...e.runs, run] }))
    update({ run: run.id, view: null, from: null })
  }
  const openTemplate = (from: string | null = null) => update({ view: 'run-template', from })
  const executionInfo = info.status === 'success' ? info.data : null

  async function newRun() {
    try {
      addRun(await createRun(experiment.id, {}))
    } catch (error) {
      toast({ title: 'Couldn’t record a run', description: error instanceof ApiError ? error.message : String(error), tone: 'danger' })
    }
  }

  const toggleCompared = (runId: string) => {
    const ids = new Set(compared.map((r) => r.id))
    if (ids.has(runId)) ids.delete(runId)
    else ids.add(runId)
    update({ compare: runs.filter((r) => ids.has(r.id)).map((r) => r.id).join(',') })
  }

  return (
    <ConsoleLayout
      header={<Header experiment={experiment} setExperiment={setExperiment} view={view} onView={(v) => update({ view: v === 'compare' ? 'compare' : null, from: null })} />}
      ledgerLabel="Runs"
      ledger={
        <RunLedger
          experiment={experiment}
          view={view}
          selectedId={selected?.id ?? null}
          compared={new Set(compared.map((r) => r.id))}
          onSelect={(id) => {
            update({ run: id, view: null })
            // Below 1024px the run's detail is under the ledger: bring it into view, or
            // the tap would seem to do nothing. (Side by side, it's already visible.)
            if (window.matchMedia('(max-width: 1023.98px)').matches) {
              requestAnimationFrame(() => document.getElementById(`run-${id}`)?.scrollIntoView({ block: 'start' }))
            }
          }}
          onToggle={toggleCompared}
          onNewRun={newRun}
          onRunTemplate={() => openTemplate()}
        />
      }
      main={
        view === 'run-template' ? (
          <TemplatePane
            info={info}
            render={(data) => (
              <TemplateRunForm
                key={runAgain?.id ?? 'new'}
                experiment={experiment}
                info={data}
                from={runAgain}
                onQueued={(run) => {
                  // The design may have gained the template's metrics: take the server's copy.
                  addRun(run)
                  getExperiment(experiment.id, new AbortController().signal).then((fresh) => setExperiment(() => fresh), () => {})
                }}
                onCancel={() => update({ view: null, from: null })}
              />
            )}
          />
        ) : view === 'compare' ? (
          <CompareView key={compared.map((r) => r.id).join()} experiment={experiment} runs={compared} />
        ) : selected ? (
          <RunDetail
            key={selected.id}
            experiment={experiment}
            run={selected}
            onChange={replaceRun}
            onCreated={addRun}
            onSelect={(id) => update({ run: id })}
            onRunAgain={(id) => openTemplate(id)}
            info={executionInfo}
            onDeleted={(id) => {
              setExperiment((e) => ({ ...e, runs: e.runs.filter((r) => r.id !== id).map((r) => (r.based_on_id === id ? { ...r, based_on_id: null } : r)) }))
              update({ run: null })
            }}
          />
        ) : (
          <div className="p-4 md:p-6">
            <EmptyState
              icon={FlaskConical}
              size="sm"
              title="No runs yet"
              description="A run is one attempt at the experiment: its configuration, what happened, and the results it produced. Record one you ran elsewhere, or have Axiom run one of its predefined templates."
              actions={
                <>
                  <Button variant="primary" size="sm" onClick={newRun}>
                    <Plus /> Record a run
                  </Button>
                  <Button size="sm" onClick={() => openTemplate()}>
                    <Cpu /> Run a template
                  </Button>
                </>
              }
            />
          </div>
        )
      }
    />
  )
}

function Header({
  experiment,
  setExperiment,
  view,
  onView,
}: {
  experiment: Experiment
  setExperiment: (update: (current: Experiment) => Experiment) => void
  view: 'runs' | 'compare' | 'run-template'
  onView: (view: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const design = [experiment.method, experiment.dataset].filter(Boolean).join(' on ')
  return (
    <header className="grid gap-4 border-b border-border bg-sheet px-4 py-4 md:px-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="grid min-w-0 max-w-reading gap-1">
          <Link to="/experiment-lab" className="w-fit rounded-xs type-meta text-muted-foreground no-underline hover:text-foreground hover:underline">
            {module.name}
          </Link>
          <h1 className="m-0 type-heading text-foreground">{experiment.name}</h1>
          {design && <p className="m-0 type-body text-muted-foreground">{design}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
            <Pencil /> {editing ? 'Close the design' : 'Edit the design'}
          </Button>
          <DeleteExperiment experiment={experiment} />
        </div>
      </div>

      {editing ? (
        <EditDesign
          experiment={experiment}
          onDone={(updated) => {
            if (updated) setExperiment(() => updated)
            setEditing(false)
          }}
        />
      ) : (
        <Design experiment={experiment} />
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <Segmented
          legend="Show"
          name="experiment-view"
          value={view === 'compare' ? 'compare' : 'runs'}
          onChange={onView}
          options={[
            { value: 'runs', label: 'Runs' },
            { value: 'compare', label: 'Compare runs' },
          ]}
        />
        <p className="m-0 flex max-w-reading items-start gap-1.5 type-meta text-subtle-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          A reported run’s status, times and results are what you report. An executed run ran one of Axiom’s predefined templates, and everything about it comes from that execution.
        </p>
      </div>
    </header>
  )
}

function Design({ experiment }: { experiment: Experiment }) {
  const items: [string, React.ReactNode][] = []
  if (experiment.hypothesis) items.push(['Hypothesis', experiment.hypothesis])
  if (experiment.description) items.push(['Description', experiment.description])
  if (experiment.dataset_details) items.push(['Dataset details', experiment.dataset_details])
  if (experiment.metrics.length)
    items.push([
      'Judged by',
      experiment.metrics.map((m, i) => (
        <span key={m.name}>
          {i > 0 && ', '}
          <span className="font-mono text-sm">{m.name}</span>
          {m.goal && <span className="text-muted-foreground"> ({GOAL_LABEL[m.goal].toLowerCase()})</span>}
        </span>
      )),
    ])
  if (experiment.paper)
    items.push([
      'Paper',
      <Link key="paper" to={`/library/${experiment.paper.id}`} className="rounded-xs text-primary underline underline-offset-2">
        {experiment.paper.title}
      </Link>,
    ])
  if (experiment.workspace)
    items.push([
      'Workspace',
      <Link key="workspace" to={`/workspace/${experiment.workspace.id}`} className="rounded-xs text-primary underline underline-offset-2">
        {experiment.workspace.name}
      </Link>,
    ])
  if (items.length === 0) return null
  return (
    <dl className="m-0 grid max-w-page gap-x-8 gap-y-2.5 md:grid-cols-2">
      {items.map(([term, value]) => (
        <div key={term} className={cn('grid min-w-0 gap-0.5', term === 'Hypothesis' && 'md:col-span-2')}>
          <dt className="type-meta text-subtle-foreground">{term}</dt>
          <dd className="m-0 line-clamp-3 type-body text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function EditDesign({ experiment, onDone }: { experiment: Experiment; onDone: (updated: Experiment | null) => void }) {
  const toast = useToast()
  const fetcher = useCallback(async (signal: AbortSignal) => {
    const [papers, workspaces] = await Promise.all([listPapers(signal), listWorkspaces(signal)])
    return { papers: papers.items, workspaces: workspaces.items }
  }, [])
  const options = useApiQuery(fetcher)
  if (options.status === 'loading') return <span className="skeleton h-40 w-full max-w-reading" aria-hidden="true" />
  if (options.status === 'error') return <ErrorNotice title="Couldn't load your papers and workspaces" error={options.error} onRetry={options.reload} size="sm" />
  return (
    <div className="max-w-reading rounded-md bg-card p-4 shadow-raised md:p-5">
      <ExperimentForm
        initial={{
          name: experiment.name,
          description: experiment.description,
          hypothesis: experiment.hypothesis,
          method: experiment.method,
          dataset: experiment.dataset,
          dataset_details: experiment.dataset_details,
          metrics: experiment.metrics.length ? experiment.metrics : [{ name: '', goal: null }],
          workspace_id: experiment.workspace?.id ?? null,
          paper_id: experiment.paper?.id ?? null,
        }}
        papers={options.data.papers}
        workspaces={options.data.workspaces}
        submitLabel="Save the design"
        onCancel={() => onDone(null)}
        onSubmit={async (fields) => {
          const updated = await updateExperiment(experiment.id, fields)
          toast({ title: 'Design saved', tone: 'success' })
          onDone(updated)
        }}
      />
    </div>
  )
}

function DeleteExperiment({ experiment }: { experiment: Experiment }) {
  const navigate = useNavigate()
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
          <AlertDialogTitle>Delete {experiment.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {plural(experiment.runs.length, 'run')} and their results are deleted with it. Its paper and workspace stay. This can’t be undone.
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
                await deleteExperiment(experiment.id)
                toast({ title: 'Experiment deleted', description: experiment.name, tone: 'success' })
                navigate('/experiment-lab')
              } catch (error) {
                setDeleting(false)
                toast({ title: 'Couldn’t delete the experiment', description: error instanceof ApiError ? error.message : String(error), tone: 'danger' })
              }
            }}
          >
            Delete experiment
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

type LedgerProps = {
  experiment: Experiment
  view: 'runs' | 'compare' | 'run-template'
  selectedId: string | null
  compared: Set<string>
  onSelect: (runId: string) => void
  onToggle: (runId: string) => void
  onNewRun: () => void
  onRunTemplate: () => void
}

/** The experiment's runs, oldest first. In the comparison, each has a checkbox instead. */
function RunLedger({ experiment, view, selectedId, compared, onSelect, onToggle, onNewRun, onRunTemplate }: LedgerProps) {
  const lead = experiment.metrics[0]?.name
  return (
    <div className="grid gap-2 p-3">
      <div className="grid gap-2 px-1">
        <h2 className="m-0 type-subheading text-foreground">{view === 'compare' ? `Compare ${compared.size} of ${experiment.runs.length}` : plural(experiment.runs.length, 'run')}</h2>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={experiment.runs.length ? 'secondary' : 'primary'} onClick={onNewRun}>
            <Plus /> Record a run
          </Button>
          <Button size="sm" variant="secondary" onClick={onRunTemplate} aria-current={view === 'run-template' || undefined}>
            <Cpu /> Run a template
          </Button>
        </div>
      </div>
      {experiment.runs.length > 0 && (
        <ol role="list" className="m-0 grid list-none gap-1 p-0">
          {experiment.runs.map((run) => {
            const leadValue = lead ? run.metrics.find((m) => m.name === lead)?.value : undefined
            const summary = (
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {run.origin === 'executed' && (
                      <>
                        <Cpu aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="sr-only">Executed by Axiom: </span>
                      </>
                    )}
                    <span className="truncate type-body font-semibold text-foreground">{run.name}</span>
                  </span>
                  <StatusMark status={run.status} />
                </span>
                <span className="flex items-center justify-between gap-2 type-meta text-subtle-foreground">
                  <span className="truncate">
                    {leadValue !== undefined && leadValue !== null ? (
                      <>
                        <span className="font-mono">{lead}</span> <span className="text-foreground tabular-nums">{formatNumber(leadValue)}</span>
                      </>
                    ) : run.status === 'queued' ? (
                      'Waiting for the worker'
                    ) : run.status === 'running' && run.origin === 'executed' ? (
                      `Running, ${Math.round((run.execution?.progress ?? 0) * 100)}%`
                    ) : run.status === 'planned' || (run.origin === 'executed' && run.status !== 'completed') ? (
                      'No results'
                    ) : (
                      'No final value recorded'
                    )}
                  </span>
                  <span className="shrink-0">{timeAgo(run.completed_at ?? run.created_at)}</span>
                </span>
              </span>
            )
            return (
              <li key={run.id}>
                {view === 'compare' ? (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-sm px-2.5 py-2 hover:bg-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
                    <input type="checkbox" checked={compared.has(run.id)} onChange={() => onToggle(run.id)} className="mt-1.5 accent-primary" />
                    {summary}
                  </label>
                ) : (
                  <button
                    type="button"
                    aria-current={(view === 'runs' && run.id === selectedId) || undefined}
                    onClick={() => onSelect(run.id)}
                    className={cn(
                      'flex w-full cursor-pointer items-start rounded-sm px-2.5 py-2 text-left transition-colors',
                      view === 'runs' && run.id === selectedId ? 'bg-card shadow-raised ring-1 ring-primary/40' : 'hover:bg-accent',
                    )}
                  >
                    {summary}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

/** The template form needs the templates and limits: their loading and error states. */
function TemplatePane({ info, render }: { info: ReturnType<typeof useApiQuery<ExecutionInfo>>; render: (info: ExecutionInfo) => React.ReactNode }) {
  if (info.status === 'loading') return <span className="m-4 skeleton block h-64 md:m-6" aria-hidden="true" />
  if (info.status === 'error') {
    return (
      <div className="p-4 md:p-6">
        <ErrorNotice title="Couldn't load the templates" error={info.error} onRetry={info.reload} />
      </div>
    )
  }
  return render(info.data)
}
