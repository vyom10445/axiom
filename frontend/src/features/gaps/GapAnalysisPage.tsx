import { FileSearch, RotateCw, Trash2 } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { AiUsageNote } from '@/components/AiUsageNote'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { PaperMark } from '@/components/PaperMark'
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
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { ApiError } from '@/lib/api-client'
import { longDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { deleteGapAnalysis, findGaps, type GapAnalysis, type GapStaleReason, getGapAnalysis, type Level } from './api'
import { GapView, LevelMark } from './GapView'
import { corpusTitle, LEVELS } from './presentation'

const module = getModule('gaps')
const tone = STAGE_STYLES[module.stage].text

const STALE: Record<GapStaleReason, string> = {
  analysis_changed: 'One of the papers was analyzed again after these gaps were found.',
  paper_removed: 'One of the papers has been deleted from the Library. What was found is still shown.',
  finder_changed: 'Gap finding has been updated since these gaps were found.',
  workspace_changed: 'The workspace’s analyzed papers have changed since these gaps were found.',
}

function ModuleMeta() {
  return (
    <span className="type-meta">
      <Link to="/gaps" className={cn('rounded-xs no-underline hover:underline', tone)}>
        {module.name}
      </Link>
      <span className="text-subtle-foreground">, {getStage(module.stage).name}</span>
    </span>
  )
}

/** /gaps/:gapAnalysisId: a stored gap analysis. */
export function GapAnalysisPage() {
  const { gapAnalysisId = '' } = useParams()
  const fetcher = useCallback((signal: AbortSignal) => getGapAnalysis(gapAnalysisId, signal), [gapAnalysisId])
  const query = useApiQuery(fetcher)
  useDocumentTitle(query.status === 'success' ? corpusTitle(query.data.papers.length, query.data.corpus.workspace) : 'Research gaps')

  return (
    <DocumentLayout wide>
      {query.status === 'loading' && (
        <div aria-hidden="true" className="grid max-w-reading gap-3">
          <span className="skeleton h-8 w-2/3" />
          <span className="skeleton h-4 w-4/5" />
          <span className="skeleton h-4 w-3/5" />
          <span className="sr-only" role="status">
            Loading
          </span>
        </div>
      )}
      {query.status === 'error' &&
        (query.error.status === 404 || query.error.status === 422 ? (
          <EmptyState
            icon={FileSearch}
            tone={tone}
            title="Gap analysis not found"
            description="It may have been deleted, or the link is incomplete."
            actions={
              <Button asChild variant="secondary" size="sm">
                <Link to="/gaps">Choose papers</Link>
              </Button>
            }
          />
        ) : (
          <ErrorNotice title="Couldn't load these gaps" error={query.error} onRetry={query.reload} />
        ))}
      {query.status === 'success' && <Detail key={query.data.id} initial={query.data} />}
    </DocumentLayout>
  )
}

function Detail({ initial }: { initial: GapAnalysis }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [analysis, setAnalysis] = useState(initial)
  const [running, setRunning] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)
  const workspace = analysis.corpus.workspace

  async function again() {
    setRunning(true)
    setFailure(null)
    try {
      // From a workspace: its analyzed papers now (they may have changed). Otherwise the same papers.
      const next = await findGaps(workspace ? { workspace_id: workspace.id } : { paper_ids: analysis.papers.map((p) => p.paper_id) })
      toast({ title: 'Gaps found again', description: `${next.papers.length} papers`, tone: 'success' })
      if (next.id !== analysis.id) navigate(`/gaps/${next.id}`, { replace: true })
      else setAnalysis(next)
    } catch (error) {
      setFailure(error instanceof ApiError ? error : new ApiError(String(error), 0))
    } finally {
      setRunning(false)
    }
  }

  return (
    <>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<ModuleMeta />}
        title={corpusTitle(analysis.papers.length, workspace)}
        description="Possible gaps across these papers, each with the passages it rests on and how it is known. They describe these papers only: check the wider literature before relying on one."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {analysis.stale !== 'paper_removed' && <FindAgain running={running} fromWorkspace={!!workspace} onConfirm={again} />}
            <DeleteGapAnalysis
              id={analysis.id}
              onDeleted={() => {
                toast({ title: 'Gap analysis deleted', tone: 'success' })
                navigate('/gaps', { replace: true })
              }}
            />
          </div>
        }
      />

      {failure && <ErrorNotice className="mb-8" title="Couldn't find the gaps again. The previous ones are still shown." error={failure} onRetry={running ? undefined : again} />}

      <div className={cn('grid gap-12 transition-opacity', running && 'pointer-events-none opacity-50')} aria-busy={running || undefined}>
        {running && (
          <p role="status" className="m-0 type-body text-muted-foreground">
            Finding the gaps again…
          </p>
        )}
        <Scope analysis={analysis} />
        <GapView analysis={analysis} />
      </div>
    </>
  )
}

/**
 * What the gaps are based on: the papers, what each one's analysis covers, and what a
 * gap here can and can't mean. The frame for reading every gap below it.
 */
function Scope({ analysis }: { analysis: GapAnalysis }) {
  const { corpus, papers } = analysis
  const years = corpus.years ? (corpus.years[0] === corpus.years[1] ? `published ${corpus.years[0]}` : `published ${corpus.years[0]}–${corpus.years[1]}`) : null
  return (
    <section aria-labelledby="scope-title" className="grid gap-6 border-y border-border py-6">
      <div className="grid max-w-reading gap-2">
        <h2 id="scope-title" className="m-0 type-heading text-foreground">
          What these gaps are based on
        </h2>
        <p className="m-0 type-lead text-foreground">
          {corpus.size} papers{corpus.workspace && ` from the workspace ${corpus.workspace.name}`}
          {years && `, ${years}`}. A gap here means these papers don’t address it. It says nothing about research outside them.
        </p>
        {analysis.stale && (
          <p role="status" className="m-0 type-body text-warning">
            {STALE[analysis.stale]}
            {analysis.stale !== 'paper_removed' && ' Find the gaps again to bring them up to date.'}
          </p>
        )}
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-3">
          <ol role="list" aria-label="Papers read" className="m-0 grid list-none gap-2 p-0">
            {papers.map((p) => (
              <li key={p.letter} className="flex items-start gap-2.5">
                <PaperMark letter={p.letter} className="mt-0.5" />
                <span className="min-w-0 type-body">
                  <Link to={`/intelligence/${p.paper_id}`} className="rounded-xs text-foreground no-underline hover:underline">
                    {p.title}
                  </Link>
                  {p.publication_year && <span className="text-subtle-foreground"> ({p.publication_year})</span>}
                  {p.analysis_stale && <span className="block type-meta text-warning">Its analysis was out of date when read.</span>}
                </span>
              </li>
            ))}
          </ol>
          {corpus.not_analyzed.length > 0 && (
            <div className="grid gap-1">
              <p className="m-0 type-meta text-subtle-foreground">
                Left out: {corpus.not_analyzed.length === 1 ? 'a paper of the workspace has' : `${corpus.not_analyzed.length} papers of the workspace have`} no analysis.
              </p>
              <ul role="list" className="m-0 grid list-none gap-0.5 p-0">
                {corpus.not_analyzed.map((p) => (
                  <li key={p.paper_id} className="type-meta">
                    <Link to={`/intelligence/${p.paper_id}`} className="rounded-xs text-muted-foreground no-underline hover:underline">
                      {p.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="m-0 type-meta text-subtle-foreground">
            Found {longDate(analysis.generated_at)} by {analysis.model}, from each paper’s stored analysis and the {corpus.passages_supplied} passages it cites
            {corpus.passages_omitted > 0 && ` (${corpus.passages_omitted} more left out to fit)`}. Only those passages were read, not the papers’ full text.
          </p>
        </div>
        <Coverage analysis={analysis} />
      </div>

      <Levels />
    </section>
  )
}

/** Which aspects each paper's analysis found: what the gaps could draw on. */
function Coverage({ analysis }: { analysis: GapAnalysis }) {
  const letters = analysis.papers.map((p) => p.letter)
  return (
    <div className="grid content-start gap-2 overflow-x-auto">
      <table className="w-full border-collapse type-meta">
        <caption className="mb-2 text-left text-subtle-foreground">
          What each paper’s analysis found. A hollow mark means the passages analyzed don’t mention it, not that the paper lacks it.
        </caption>
        <thead>
          <tr>
            <th scope="col" className="sr-only">
              Aspect
            </th>
            {letters.map((letter) => (
              <th key={letter} scope="col" className="w-7 pb-1.5 font-normal">
                <span className="sr-only">Paper </span>
                <PaperMark letter={letter} className="mx-auto" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {analysis.corpus.aspects.map((aspect) => (
            <tr key={aspect.key} className="border-t border-border">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal text-muted-foreground">
                {aspect.title}
              </th>
              {letters.map((letter) => {
                const found = aspect.found.includes(letter)
                return (
                  <td key={letter} className="py-1.5 text-center">
                    <span role="img" aria-label={found ? 'Found' : 'Not found'} className="inline-grid size-3 place-items-center">
                      <span className={cn('size-2 rounded-full', found ? STAGE_STYLES.create.bg : 'border border-subtle-foreground')} />
                    </span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The three evidence levels, defined once, where every gap's level is read from. */
function Levels() {
  return (
    <dl className="m-0 grid gap-4 md:grid-cols-3">
      {(['stated', 'pattern', 'hypothesis'] as Level[]).map((level) => (
        <div key={level} className="grid content-start gap-1">
          <dt className="flex items-center gap-2 type-body font-semibold text-foreground">
            <LevelMark level={level} />
            {LEVELS[level].label}
          </dt>
          <dd className="m-0 type-meta text-muted-foreground">{LEVELS[level].description}</dd>
        </div>
      ))}
    </dl>
  )
}

function FindAgain({ running, fromWorkspace, onConfirm }: { running: boolean; fromWorkspace: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="secondary" loading={running}>
          <RotateCw /> Find gaps again
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <div className="grid gap-2">
          <AlertDialogTitle>Find the gaps again?</AlertDialogTitle>
          <AlertDialogDescription>
            {fromWorkspace ? 'It reads the workspace’s analyzed papers as they are now. ' : ''}The new result replaces this one for the same papers; if it
            fails, this one stays. Results can differ between runs. <AiUsageNote />
          </AlertDialogDescription>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="ghost">Cancel</Button>
          </AlertDialogCancel>
          <Button
            variant="primary"
            onClick={() => {
              setOpen(false)
              onConfirm()
            }}
          >
            Find gaps again
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function DeleteGapAnalysis({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    setPending(true)
    setError(null)
    try {
      await deleteGapAnalysis(id)
      setOpen(false)
      onDeleted()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
      setPending(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        setOpen(next)
        setError(null)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="destructive">
          <Trash2 /> Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <div className="grid gap-2">
          <AlertDialogTitle>Delete this gap analysis?</AlertDialogTitle>
          <AlertDialogDescription>The papers and their analyses stay. This can’t be undone.</AlertDialogDescription>
        </div>
        {error && (
          <p role="alert" className="m-0 type-body text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="ghost" disabled={pending}>
              Cancel
            </Button>
          </AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} loading={pending}>
            <Trash2 /> Delete gap analysis
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
