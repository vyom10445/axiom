import { BookOpenText, FileSearch, Layers, RotateCw, Waypoints } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { AiUsageNote } from '@/components/AiUsageNote'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { VisualizationRecommendations, VisualizationRecommendationsPointer } from '@/components/VisualizationRecommendations'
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
import { analyzePaper, getAnalysis, getPaper, type IntelligencePaper, type PaperAnalysis, type StaleReason } from './api'
import { AnalysisView } from './AnalysisView'

const module = getModule('intelligence')
const tone = STAGE_STYLES[module.stage].text

const STALE: Record<StaleReason, string> = {
  reprocessed: "The paper's text was extracted again after this analysis was made.",
  file_changed: "The paper's PDF changed after this analysis was made.",
  analyzer_changed: 'The analyzer has been updated since this analysis was made.',
  embeddings_changed: "The paper's passages were indexed again after this analysis was made.",
}

/** /intelligence/:paperId: one paper's structured analysis, stored and reusable. */
export function AnalysisPage() {
  const { paperId = '' } = useParams()
  const fetchPaper = useCallback((signal: AbortSignal) => getPaper(paperId, signal), [paperId])
  const paper = useApiQuery(fetchPaper)
  useDocumentTitle(paper.status === 'success' ? `Analysis: ${paper.data.title}` : module.name)

  return (
    <DocumentLayout wide>
      {paper.status === 'loading' && <HeaderSkeleton />}
      {paper.status === 'error' &&
        (paper.error.status === 404 || paper.error.status === 422 ? (
          <EmptyState
            icon={FileSearch}
            tone={tone}
            title="Paper not found"
            description="It may have been removed, or the link is incomplete. Choose a paper to analyze."
            actions={
              <Button asChild variant="secondary" size="sm">
                <Link to="/intelligence">Choose a paper</Link>
              </Button>
            }
          />
        ) : (
          <ErrorNotice title="Couldn't load this paper" error={paper.error} onRetry={paper.reload} />
        ))}
      {paper.status === 'success' && <Analysis key={paper.data.id} paper={paper.data} />}
    </DocumentLayout>
  )
}

function Analysis({ paper }: { paper: IntelligencePaper }) {
  const toast = useToast()
  const fetchAnalysis = useCallback((signal: AbortSignal) => getAnalysis(paper.id, signal), [paper.id])
  const stored = useApiQuery(fetchAnalysis)
  const [running, setRunning] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)
  // A just-generated analysis replaces what was loaded (which may have been "none": a 404).
  const [fresh, setFresh] = useState<PaperAnalysis | null>(null)

  const analysis = fresh ?? (stored.status === 'success' ? stored.data : null)
  const notAnalyzed = !fresh && stored.status === 'error' && stored.error.status === 404
  const ready = paper.file?.processing_status === 'completed' && paper.file.embedding_status === 'completed'

  async function run() {
    setRunning(true)
    setFailure(null)
    try {
      const result = await analyzePaper(paper.id)
      setFresh(result)
      toast({ title: analysis ? 'Analysis updated' : 'Paper analyzed', description: paper.title, tone: 'success' })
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
        meta={
          <span className="type-meta">
            <Link to="/intelligence" className={cn('rounded-xs no-underline hover:underline', tone)}>
              {module.name}
            </Link>
            <span className="text-subtle-foreground">, {getStage(module.stage).name}</span>
          </span>
        }
        title={paper.title}
        description="A structured analysis extracted from the paper's own text. Every item links to the passage it comes from."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {paper.file && (
              <Button asChild variant="secondary">
                <Link to={`/reader/${paper.id}`}>
                  <BookOpenText /> Read
                </Link>
              </Button>
            )}
            {analysis && (
              <Button asChild variant="secondary">
                <Link to={`/graph?${new URLSearchParams({ node: `paper:${paper.id}`, focus: `paper:${paper.id}` })}`}>
                  <Waypoints /> Graph
                </Link>
              </Button>
            )}
            {analysis && <AnalyzeAgain running={running} onConfirm={run} />}
          </div>
        }
      />

      {failure && (
        <ErrorNotice
          className="mb-8"
          title={analysis ? "Couldn't update the analysis. The previous one is still shown." : "Couldn't analyze this paper"}
          error={failure}
          onRetry={running ? undefined : run}
        />
      )}

      {!fresh && stored.status === 'loading' && <SectionsSkeleton label="Loading the analysis" />}
      {!fresh && stored.status === 'error' && !notAnalyzed && (
        <ErrorNotice title="Couldn't load the analysis" error={stored.error} onRetry={stored.reload} />
      )}

      {notAnalyzed &&
        (running ? (
          <Generating />
        ) : (
          <EmptyState
            icon={Layers}
            tone={tone}
            preview="list"
            title="Not analyzed yet"
            description={
              ready
                ? (
                    <>
                      Extract this paper's problem, contributions, methods, datasets, metrics, findings, limitations and future work, each linked to its
                      evidence. It takes about 10 to 30 seconds. <AiUsageNote />
                    </>
                  )
                : "This paper isn't ready yet: its text is still being extracted and indexed, or that failed. Check its record in the Library."
            }
            actions={
              ready ? (
                <Button variant="primary" size="sm" onClick={run}>
                  <Layers /> Analyze paper
                </Button>
              ) : (
                <Button asChild variant="secondary" size="sm">
                  <Link to={`/library/${paper.id}`}>Go to its record</Link>
                </Button>
              )
            }
          />
        ))}

      {analysis && (
        <div className={cn('grid gap-8 transition-opacity', running && 'pointer-events-none opacity-50')} aria-busy={running || undefined}>
          {running && (
            <p role="status" className="m-0 type-body text-muted-foreground">
              Analyzing the paper again…
            </p>
          )}
          <Provenance analysis={analysis} />
          <VisualizationRecommendationsPointer analysis={analysis} />
          <AnalysisView analysis={analysis} after={<VisualizationRecommendations analysis={analysis} />} />
        </div>
      )}
    </>
  )
}

/** Where the analysis came from and how much of the paper it read: the honest frame for everything below. */
function Provenance({ analysis }: { analysis: PaperAnalysis }) {
  const { coverage } = analysis
  const pages = pageRanges(coverage.pages)
  return (
    <div className="grid max-w-reading gap-3 border-y border-border py-4">
      {analysis.stale && (
        <p role="status" className="m-0 type-body text-warning">
          {STALE[analysis.stale]} Analyze it again to bring it up to date.
        </p>
      )}
      <p className="m-0 type-body text-muted-foreground">
        Analyzed {longDate(analysis.generated_at)} by {analysis.model}, from {coverage.passages_analyzed} of the paper's {coverage.paper_chunks} passages
        {pages && ` (pages ${pages})`}, chosen for each aspect by meaning, plus the abstract and conclusion.
      </p>
      <p className="m-0 type-meta text-subtle-foreground">
        Each page reference opens the passage the item cites. References show where the model says an item comes from; only their existence, and the
        numbers and quotations in them, are checked against the passage. Items marked Interpretation are the model's reading, not statements of the
        paper. “Not found” covers the passages analyzed, not the whole paper.
      </p>
    </div>
  )
}

function AnalyzeAgain({ running, onConfirm }: { running: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="secondary" loading={running}>
          <RotateCw /> Analyze again
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <div className="grid gap-2">
          <AlertDialogTitle>Analyze this paper again?</AlertDialogTitle>
          <AlertDialogDescription>
            The new analysis replaces this one; if it fails, this one stays. Results can differ between runs. <AiUsageNote />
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
            Analyze again
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function Generating() {
  return (
    <div className="grid gap-4">
      <p role="status" className="m-0 type-body text-muted-foreground">
        Finding the passages for each of ten aspects, then extracting them in one request. This takes about 10 to 30 seconds.
      </p>
      <SectionsSkeleton label="Analyzing" />
    </div>
  )
}

function SectionsSkeleton({ label }: { label: string }) {
  return (
    <div aria-hidden="true" className="grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12">
      <div className="grid content-start gap-2.5">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className="skeleton h-3.5 w-4/5" />
        ))}
      </div>
      <div className="grid content-start gap-8">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid gap-2.5">
            <span className="skeleton h-5 w-48" />
            <span className="skeleton h-3.5 w-full" />
            <span className="skeleton h-3.5 w-11/12" />
            <span className="skeleton h-3.5 w-3/5" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  )
}

function HeaderSkeleton() {
  return (
    <div aria-hidden="true" className="mb-10 grid gap-3">
      <span className="skeleton h-3 w-40" />
      <span className="skeleton h-8 w-3/4" />
      <span className="skeleton h-4 w-1/2" />
    </div>
  )
}

/** [1, 2, 3, 5, 7, 8] → "1–3, 5, 7–8" */
function pageRanges(pages: number[]): string {
  const parts: string[] = []
  for (let i = 0; i < pages.length; i++) {
    let j = i
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++
    parts.push(i === j ? String(pages[i]) : `${pages[i]}–${pages[j]}`)
    i = j
  }
  return parts.join(', ')
}
