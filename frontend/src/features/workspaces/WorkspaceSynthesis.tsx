import { Workflow } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { ApiError } from '@/lib/api-client'
import { timeAgo } from '@/lib/format'
import { getSynthesisInputs, startWorkflow, WORKFLOW_MAX_PAPERS, WORKFLOW_MIN_PAPERS, type WorkspacePaper } from './api'

const tone = STAGE_STYLES.orchestrate.text

const STATUS: Record<string, string> = { queued: 'waiting to start', running: 'running', completed: 'complete', failed: 'stopped' }

/** Oldest first (unknown years last): the order the workflow letters them A, B, … */
function byYear(a: WorkspacePaper, b: WorkspacePaper): number {
  return (a.publication_year ?? 9999) - (b.publication_year ?? 9999) || a.title.localeCompare(b.title)
}

/**
 * Start the research workflow over 2–5 of this workspace's papers: it analyzes each,
 * compares them, finds recurring limitations and gaps, then writes a cited synthesis.
 * A paper can be chosen once it has a current analysis or is indexed for search.
 */
export function WorkspaceSynthesis({ workspaceId }: { workspaceId: string }) {
  const fetcher = useCallback((signal: AbortSignal) => getSynthesisInputs(workspaceId, signal), [workspaceId])
  const query = useApiQuery(fetcher)

  return (
    <section aria-labelledby="synthesis-title" className="mt-10 border-t border-border pt-8">
      <h2 id="synthesis-title" className="m-0 mb-1 type-heading text-foreground">
        Research synthesis
      </h2>
      <p className="m-0 mb-4 max-w-reading type-body text-muted-foreground">
        Choose 2 to 5 papers. Axiom analyzes each one (reusing current analyses), compares them, finds the limitations they share, and writes a synthesis in
        which every sentence cites checked statements and the passages behind them.
      </p>
      {query.status === 'loading' && <span aria-hidden="true" className="skeleton block h-32 w-full" />}
      {query.status === 'error' && <ErrorNotice size="sm" title="Couldn't load this workspace's papers" error={query.error} onRetry={query.reload} />}
      {query.status === 'success' && <Picker workspaceId={workspaceId} {...query.data} />}
    </section>
  )
}

function Picker({ workspaceId, papers, analyzed, workflows }: { workspaceId: string } & Awaited<ReturnType<typeof getSynthesisInputs>>) {
  const toast = useToast()
  const navigate = useNavigate()
  const sorted = [...papers].sort(byYear)
  const ready = (p: WorkspacePaper) => analyzed.has(p.id) || p.file?.embedding_status === 'completed'
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(sorted.filter(ready).slice(0, WORKFLOW_MAX_PAPERS).map((p) => p.id)))
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const order = sorted.filter((p) => chosen.has(p.id))
  const needsAnalysis = order.filter((p) => !analyzed.has(p.id)).length
  const requests = needsAnalysis + 3

  if (papers.length < WORKFLOW_MIN_PAPERS) {
    return (
      <p className="m-0 type-body text-subtle-foreground">
        {papers.length === 0 ? 'This workspace has no papers yet.' : 'This workspace has one paper.'} A synthesis needs at least two.
      </p>
    )
  }

  function toggle(id: string) {
    setChosen((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function start() {
    setStarting(true)
    setError(null)
    try {
      const workflow = await startWorkflow(workspaceId, order.map((p) => p.id))
      toast({ title: 'Workflow started', description: `${order.length} papers`, tone: 'success' })
      navigate(`/agents/${workflow.id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(String(err), 0))
      setStarting(false)
    }
  }

  const tooMany = order.length > WORKFLOW_MAX_PAPERS
  const canStart = order.length >= WORKFLOW_MIN_PAPERS && !tooMany
  return (
    <div className="grid gap-4">
      <fieldset className="m-0 grid gap-1 rounded-md bg-card p-3 shadow-raised">
        <legend className="sr-only">Papers to include</legend>
        {sorted.map((p) => {
          const isReady = ready(p)
          const letter = order.indexOf(p) >= 0 ? 'ABCDE'[order.indexOf(p)] : null
          return (
            <label
              key={p.id}
              className={
                'flex items-start gap-2.5 rounded-sm px-2 py-1.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring ' +
                (isReady ? 'cursor-pointer hover:bg-accent' : 'cursor-not-allowed')
              }
            >
              <input type="checkbox" checked={chosen.has(p.id)} disabled={!isReady} onChange={() => toggle(p.id)} className="mt-1 accent-primary" />
              <span className="grid min-w-0 gap-0.5">
                <span className={'type-body ' + (isReady ? 'text-foreground' : 'text-muted-foreground')}>
                  {p.title}
                  {p.publication_year && <span className="text-subtle-foreground"> ({p.publication_year})</span>}
                </span>
                <span className="type-meta text-subtle-foreground">
                  {!isReady
                    ? 'Not ready: its text is still being processed, or couldn’t be extracted.'
                    : letter
                      ? `Paper ${letter}${analyzed.has(p.id) ? ', analysis reused' : ', will be analyzed'}`
                      : analyzed.has(p.id)
                        ? 'Analyzed'
                        : 'Will be analyzed if chosen'}
                </span>
              </span>
            </label>
          )
        })}
      </fieldset>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="primary" onClick={start} loading={starting} disabled={!canStart}>
          <Workflow /> Start the synthesis
        </Button>
        <span role="status" className={'type-meta ' + (tooMany ? 'text-warning' : 'text-subtle-foreground')}>
          {tooMany
            ? `Choose at most ${WORKFLOW_MAX_PAPERS} papers.`
            : order.length < WORKFLOW_MIN_PAPERS
              ? `Choose at least ${WORKFLOW_MIN_PAPERS} papers.`
              : `Up to ${requests} requests of the free AI quota; fewer if a current comparison or gap analysis of these papers is reused.`}
        </span>
      </div>
      {error && <ErrorNotice size="sm" title="Couldn't start the workflow" error={error} />}

      {workflows.length > 0 && (
        <div className="grid gap-1.5">
          <h3 className="m-0 type-subheading text-foreground">Earlier workflows</h3>
          <ul role="list" className="m-0 grid list-none gap-1 p-0">
            {workflows.map((w) => (
              <li key={w.id} className="type-body">
                <Link to={`/agents/${w.id}`} className={`rounded-xs no-underline hover:underline ${tone}`}>
                  {w.papers.length} papers, {w.interrupted ? 'interrupted' : STATUS[w.status]}
                </Link>
                <span className="type-meta text-subtle-foreground">, started {timeAgo(w.created_at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
