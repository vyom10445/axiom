import { FlaskConical, Plus } from 'lucide-react'
import { useCallback } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { longDate, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { createExperiment, type ExperimentFields, type ExperimentSummary, getGapSource, listExperiments, listPapers, listWorkspaces, type PaperOption, type WorkspaceOption } from './api'
import { ExperimentForm } from './ExperimentForm'
import { draftFromGap } from './gap-draft'
import { describeCounts, EMPTY_EXPERIMENT, GOAL_LABEL } from './presentation'

const module = getModule('experiment-lab')
const tone = STAGE_STYLES[module.stage].text

type Data = {
  experiments: ExperimentSummary[]
  papers: PaperOption[]
  workspaces: WorkspaceOption[]
  /** Fields copied from a gap; null when it can't be used any more; undefined when none was asked for. */
  draft: Partial<ExperimentFields> | null | undefined
}

/**
 * /experiment-lab: every experiment the user has recorded, and the form for a new one. The
 * form is open while the URL says so, so other modules can link to it:
 *   ?new=1&workspace=<id>                     an empty form, in that workspace
 *   ?gap=<analysis>&item=<index>&found=<time> a draft from a possible gap (gap-draft.ts)
 */
export function ExperimentsIndexPage() {
  useDocumentTitle(module.name)
  const [params, setParams] = useSearchParams()
  const gap = params.get('gap')
  const item = params.get('item') ?? ''
  const found = params.get('found') ?? ''
  const fetcher = useCallback(async (signal: AbortSignal): Promise<Data> => {
    // Without its gap (deleted, or a network error) the page still works: the form says so.
    const draft = gap
      ? getGapSource(gap, signal).then((source) => draftFromGap(source, item ? Number(item) : Number.NaN, found, longDate(source.generated_at)), () => null)
      : undefined
    const [experiments, papers, workspaces] = await Promise.all([listExperiments(signal), listPapers(signal), listWorkspaces(signal)])
    return { experiments: experiments.items, papers: papers.items, workspaces: workspaces.items, draft: await draft }
  }, [gap, item, found])
  const query = useApiQuery(fetcher)
  const creating = params.has('new') || gap !== null
  const setCreating = (open: boolean) => setParams(open ? { new: '1' } : {})

  const hasAny = query.status === 'success' && query.data.experiments.length > 0
  return (
    <DocumentLayout wide>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', tone)}>{getStage(module.stage).name}</span>}
        title={module.name}
        description="Keep a record of each experiment: what you’re testing, how every run was configured, and its results. Record runs you did elsewhere, or have Axiom run one of its built-in templates, then compare them side by side. Axiom never runs your own code."
        actions={
          hasAny && !creating ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus /> New experiment
            </Button>
          ) : undefined
        }
      />
      {query.status === 'loading' && (
        <div aria-hidden="true" className="grid gap-3 rounded-md bg-card p-5 shadow-raised">
          <span className="skeleton h-6 w-1/3" />
          <span className="skeleton h-4 w-2/3" />
          <span className="skeleton h-4 w-1/2" />
          <span className="sr-only" role="status">
            Loading experiments
          </span>
        </div>
      )}
      {query.status === 'error' && <ErrorNotice title="Couldn't load your experiments" error={query.error} onRetry={query.reload} />}
      {query.status === 'success' && <Ready data={query.data} creating={creating} setCreating={setCreating} workspaceId={params.get('workspace')} />}
    </DocumentLayout>
  )
}

function Ready({ data, creating, setCreating, workspaceId }: { data: Data; creating: boolean; setCreating: (creating: boolean) => void; workspaceId: string | null }) {
  const navigate = useNavigate()
  const toast = useToast()
  const wanted = { ...EMPTY_EXPERIMENT, workspace_id: workspaceId, ...data.draft }
  // A linked paper or workspace may be gone by now: only offer what the form can show.
  const initial: ExperimentFields = {
    ...wanted,
    workspace_id: data.workspaces.some((w) => w.id === wanted.workspace_id) ? wanted.workspace_id : null,
    paper_id: data.papers.some((p) => p.id === wanted.paper_id) ? wanted.paper_id : null,
  }

  const form = (
    <section aria-labelledby="new-experiment" className="max-w-reading rounded-md bg-card p-5 shadow-raised md:p-6">
      <h2 id="new-experiment" className="m-0 mb-5 type-heading text-foreground">
        New experiment
      </h2>
      {data.draft && (
        <p className="m-0 mb-5 type-body text-muted-foreground">
          The name and description are copied from the gap you chose. Change anything. The hypothesis is yours to write: say what you expect, and why.
        </p>
      )}
      {data.draft === null && (
        <p role="status" className="m-0 mb-5 type-body text-warning">
          That gap couldn’t be opened: it may have been deleted, or found again since. You can still start from an empty form, or go back to{' '}
          <Link to="/gaps" className="text-primary underline-offset-2 hover:underline">
            your gap analyses
          </Link>
          .
        </p>
      )}
      <ExperimentForm
        initial={initial}
        papers={data.papers}
        workspaces={data.workspaces}
        submitLabel="Create experiment"
        onCancel={() => setCreating(false)}
        onSubmit={async (fields) => {
          const experiment = await createExperiment(fields)
          toast({ title: 'Experiment created', description: experiment.name, tone: 'success' })
          navigate(`/experiment-lab/${experiment.id}`)
        }}
      />
    </section>
  )

  if (data.experiments.length === 0) {
    return creating ? (
      form
    ) : (
      <EmptyState
        icon={FlaskConical}
        tone={tone}
        preview="list"
        title="No experiments yet"
        description="Write down what you want to test and the metrics it’s judged by. Then record each run: its configuration, whether it finished, and the results it produced."
        actions={
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            <Plus /> New experiment
          </Button>
        }
      />
    )
  }

  return (
    <div className="grid gap-10">
      {creating && form}
      <section aria-labelledby="experiments" className="grid gap-3">
        <h2 id="experiments" className="m-0 type-heading text-foreground">
          Experiments
        </h2>
        <ul role="list" className="m-0 grid list-none gap-2 p-0">
          {data.experiments.map((e) => (
            <li key={e.id}>
              <ExperimentRow experiment={e} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function ExperimentRow({ experiment: e }: { experiment: ExperimentSummary }) {
  const design = [e.method, e.dataset].filter(Boolean).join(' on ')
  const judged = e.metrics.map((m) => (m.goal ? `${m.name} (${GOAL_LABEL[m.goal].toLowerCase()})` : m.name)).join(', ')
  return (
    <Link
      to={`/experiment-lab/${e.id}`}
      className="surface-interactive grid gap-x-6 gap-y-1 rounded-md px-4 py-3.5 no-underline md:grid-cols-[minmax(0,1fr)_auto]"
    >
      <span className="min-w-0">
        <span className="block type-subheading text-foreground">{e.name}</span>
        {design && <span className="block type-body text-muted-foreground">{design}</span>}
        {judged && <span className="block type-meta text-subtle-foreground">Judged by {judged}</span>}
        {(e.paper || e.workspace) && (
          <span className="block type-meta text-subtle-foreground">
            {e.paper && <>Builds on {e.paper.title}. </>}
            {e.workspace && <>In {e.workspace.name}.</>}
          </span>
        )}
      </span>
      <span className="grid content-start gap-0.5 md:text-right">
        <span className="type-meta text-foreground">{describeCounts(e.runs)}</span>
        <span className="type-meta text-subtle-foreground">Changed {timeAgo(e.last_activity_at)}</span>
      </span>
    </Link>
  )
}
