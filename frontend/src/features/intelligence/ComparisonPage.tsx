import { FileSearch, GitCompareArrows, RotateCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { AiUsageNote } from '@/components/AiUsageNote'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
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
import {
  COMPARE_MAX,
  COMPARE_MIN,
  comparePapers,
  type ComparisonStaleReason,
  deleteComparison,
  getComparison,
  getPaper,
  listAnalyses,
  listComparisons,
  type PaperComparison,
} from './api'
import { ComparisonView } from './ComparisonView'
import { PaperMark } from '@/components/PaperMark'

const module = getModule('intelligence')
const tone = STAGE_STYLES[module.stage].text
const LETTERS = 'ABCDE'

const STALE: Record<ComparisonStaleReason, string> = {
  analysis_changed: 'One of the papers was analyzed again after this comparison was made.',
  paper_removed: 'One of the compared papers has been deleted from the Library. What was compared is still shown.',
  comparator_changed: 'The comparison has been updated since this one was made.',
}

function ModuleMeta() {
  return (
    <span className="type-meta">
      <Link to="/intelligence" className={cn('rounded-xs no-underline hover:underline', tone)}>
        {module.name}
      </Link>
      <span className="text-subtle-foreground">, {getStage(module.stage).name}</span>
    </span>
  )
}

/**
 * /intelligence/compare?papers=<id>,<id>: start a comparison of the selected papers.
 * If those papers were already compared, opens that comparison instead (no model request).
 */
export function NewComparisonPage() {
  useDocumentTitle('Compare papers')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const ids = [...new Set((params.get('papers') ?? '').split(',').filter(Boolean))]
  const key = ids.join(',')
  const fetcher = useCallback(
    async (signal: AbortSignal) => {
      const [papers, analyses, comparisons] = await Promise.all([
        Promise.all(key.split(',').filter(Boolean).map((id) => getPaper(id, signal))),
        listAnalyses(signal),
        listComparisons(signal),
      ])
      const set = [...key.split(',')].sort().join(',')
      const existing = comparisons.items.find((c) => c.papers.map((p) => p.paper_id).sort().join(',') === set)
      return { papers, analyzed: new Set(analyses.items.map((a) => a.paper_id)), existing }
    },
    [key],
  )
  const query = useApiQuery(fetcher)
  const [running, setRunning] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)

  const existing = query.status === 'success' ? query.data.existing : undefined
  useEffect(() => {
    if (existing) navigate(`/intelligence/compare/${existing.id}`, { replace: true })
  }, [existing, navigate])

  async function run() {
    setRunning(true)
    setFailure(null)
    try {
      const comparison = await comparePapers(ids)
      toast({ title: 'Papers compared', description: `${comparison.papers.length} papers`, tone: 'success' })
      navigate(`/intelligence/compare/${comparison.id}`, { replace: true })
    } catch (error) {
      setFailure(error instanceof ApiError ? error : new ApiError(String(error), 0))
      setRunning(false)
    }
  }

  const header = (
    <PageHeader
      icon={<ModuleGlyph module={module} />}
      meta={<ModuleMeta />}
      title="Compare papers"
      description="Similarities, differences and conflicting findings across papers, built from their stored analyses. Each comparison cites a passage from every paper it involves."
    />
  )

  if (ids.length < COMPARE_MIN || ids.length > COMPARE_MAX) {
    return (
      <DocumentLayout wide>
        {header}
        <EmptyState
          icon={GitCompareArrows}
          tone={tone}
          title={`Choose ${COMPARE_MIN} to ${COMPARE_MAX} papers`}
          description="Select analyzed papers in Research Intelligence, then choose Compare."
          actions={
            <Button asChild variant="secondary" size="sm">
              <Link to="/intelligence">Choose papers</Link>
            </Button>
          }
        />
      </DocumentLayout>
    )
  }

  return (
    <DocumentLayout wide>
      {header}
      {query.status === 'loading' && <PapersSkeleton count={ids.length} />}
      {query.status === 'error' && (
        <ErrorNotice
          title={query.error.status === 404 || query.error.status === 422 ? 'One of these papers was not found' : "Couldn't load these papers"}
          error={query.error}
          onRetry={query.reload}
        />
      )}
      {query.status === 'success' && !query.data.existing && (
        <div className="grid max-w-reading gap-6">
          <ol role="list" className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised">
            {query.data.papers.map((paper, i) => {
              const analyzed = query.data.analyzed.has(paper.id)
              return (
                <li key={paper.id} className="flex items-center gap-3 px-4 py-3">
                  <PaperMark letter={LETTERS[i]} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 type-subheading text-foreground">{paper.title}</span>
                    {!analyzed && <span className="mt-0.5 block type-meta text-warning">Not analyzed yet: a comparison is built from each paper's analysis.</span>}
                  </span>
                  {!analyzed && (
                    <Button asChild variant="secondary" size="sm">
                      <Link to={`/intelligence/${paper.id}`}>Analyze</Link>
                    </Button>
                  )}
                </li>
              )
            })}
          </ol>
          {failure && <ErrorNotice title="Couldn't compare these papers" error={failure} onRetry={running ? undefined : run} />}
          {running ? (
            <p role="status" className="m-0 type-body text-muted-foreground">
              Comparing the papers' analyses on eight dimensions in one request. This takes about 10 to 30 seconds.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" onClick={run} disabled={query.data.papers.some((p) => !query.data.analyzed.has(p.id))}>
                <GitCompareArrows /> Compare {query.data.papers.length} papers
              </Button>
              <span className="type-meta text-subtle-foreground"><AiUsageNote /></span>
            </div>
          )}
        </div>
      )}
    </DocumentLayout>
  )
}

/** /intelligence/compare/:comparisonId: a stored comparison. */
export function ComparisonPage() {
  const { comparisonId = '' } = useParams()
  const fetcher = useCallback((signal: AbortSignal) => getComparison(comparisonId, signal), [comparisonId])
  const query = useApiQuery(fetcher)
  useDocumentTitle(query.status === 'success' ? `Comparison of ${query.data.papers.length} papers` : 'Comparison')

  return (
    <DocumentLayout wide>
      {query.status === 'loading' && <PapersSkeleton count={2} />}
      {query.status === 'error' &&
        (query.error.status === 404 || query.error.status === 422 ? (
          <EmptyState
            icon={FileSearch}
            tone={tone}
            title="Comparison not found"
            description="It may have been deleted, or the link is incomplete."
            actions={
              <Button asChild variant="secondary" size="sm">
                <Link to="/intelligence">Choose papers to compare</Link>
              </Button>
            }
          />
        ) : (
          <ErrorNotice title="Couldn't load this comparison" error={query.error} onRetry={query.reload} />
        ))}
      {query.status === 'success' && <Comparison key={query.data.id} initial={query.data} />}
    </DocumentLayout>
  )
}

function Comparison({ initial }: { initial: PaperComparison }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [comparison, setComparison] = useState(initial)
  const [running, setRunning] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)
  const remaining = comparison.stale !== 'paper_removed'

  async function again() {
    setRunning(true)
    setFailure(null)
    try {
      setComparison(await comparePapers(comparison.papers.map((p) => p.paper_id)))
      toast({ title: 'Comparison updated', description: `${comparison.papers.length} papers`, tone: 'success' })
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
        title={`Comparison of ${comparison.papers.length} papers`}
        description="Built from each paper's stored analysis. Every comparison cites a passage from each paper it involves; open its evidence to read them side by side."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {remaining && <CompareAgain running={running} onConfirm={again} />}
            <DeleteComparison
              id={comparison.id}
              onDeleted={() => {
                toast({ title: 'Comparison deleted', tone: 'success' })
                navigate('/intelligence', { replace: true })
              }}
            />
          </div>
        }
      />

      {failure && (
        <ErrorNotice className="mb-8" title="Couldn't update the comparison. The previous one is still shown." error={failure} onRetry={running ? undefined : again} />
      )}

      <div className={cn('grid gap-8 transition-opacity', running && 'pointer-events-none opacity-50')} aria-busy={running || undefined}>
        {running && (
          <p role="status" className="m-0 type-body text-muted-foreground">
            Comparing the papers again…
          </p>
        )}
        <Legend comparison={comparison} />
        <ComparisonView comparison={comparison} />
      </div>
    </>
  )
}

/** The papers, lettered, and where the comparison came from: the frame for reading it. */
function Legend({ comparison }: { comparison: PaperComparison }) {
  return (
    <div className="grid max-w-reading gap-4 border-y border-border py-4">
      <ol role="list" aria-label="Compared papers" className="m-0 grid list-none gap-2 p-0">
        {comparison.papers.map((p) => (
          <li key={p.letter} className="flex items-start gap-2.5">
            <PaperMark letter={p.letter} className="mt-0.5" />
            <span className="min-w-0 type-body">
              <Link to={`/intelligence/${p.paper_id}`} className="rounded-xs text-foreground no-underline hover:underline">
                {p.title}
              </Link>
              {p.publication_year && <span className="text-subtle-foreground"> ({p.publication_year})</span>}
              {p.analysis_stale && <span className="block type-meta text-warning">Its analysis was out of date when compared.</span>}
            </span>
          </li>
        ))}
      </ol>
      {comparison.stale && (
        <p role="status" className="m-0 type-body text-warning">
          {STALE[comparison.stale]}
          {comparison.stale !== 'paper_removed' && ' Compare again to bring it up to date.'}
        </p>
      )}
      <p className="m-0 type-body text-muted-foreground">
        Compared {longDate(comparison.generated_at)} by {comparison.model}, from the papers' analyses and the {comparison.coverage.passages_supplied}{' '}
        passages they cite{comparison.coverage.passages_omitted > 0 && ` (${comparison.coverage.passages_omitted} more left out to fit)`}.
      </p>
      <p className="m-0 type-meta text-subtle-foreground">
        Comparisons are the model's reading of the papers. Each one is checked to cite a passage of every paper it involves, and its numbers and
        quotations are checked against those passages; whether the passages support it is not checked, and a detail of one paper can be attributed
        to another. Open the evidence to compare the passages yourself. A paper whose analysis found nothing for a dimension is shown as not found,
        never as different.
      </p>
    </div>
  )
}

function CompareAgain({ running, onConfirm }: { running: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="secondary" loading={running}>
          <RotateCw /> Compare again
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <div className="grid gap-2">
          <AlertDialogTitle>Compare these papers again?</AlertDialogTitle>
          <AlertDialogDescription>
            The new comparison replaces this one, using the papers' current analyses; if it fails, this one stays. Results can differ
            between runs. <AiUsageNote />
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
            Compare again
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function DeleteComparison({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    setPending(true)
    setError(null)
    try {
      await deleteComparison(id)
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
          <AlertDialogTitle>Delete this comparison?</AlertDialogTitle>
          <AlertDialogDescription>The papers and their analyses stay. This can't be undone.</AlertDialogDescription>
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
            <Trash2 /> Delete comparison
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function PapersSkeleton({ count }: { count: number }) {
  return (
    <div aria-hidden="true" className="grid max-w-reading gap-3">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="skeleton h-5 w-4/5" />
      ))}
      <span className="sr-only" role="status">
        Loading
      </span>
    </div>
  )
}
