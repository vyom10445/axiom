import { Layers } from 'lucide-react'
import { useCallback } from 'react'
import { Link } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { longDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { type AnalysisSummary, type IntelligencePaper, listAnalyses, listPapers, PAPER_LIMIT } from './api'

const module = getModule('intelligence')
const tone = STAGE_STYLES[module.stage].text

/**
 * /intelligence: the papers that can be analyzed, and which already are. Analysis is
 * per paper today; comparing papers side by side (built on these stored analyses) is
 * the module's next capability.
 */
export function IntelligenceIndexPage() {
  useDocumentTitle(module.name)
  const fetcher = useCallback(
    async (signal: AbortSignal) => {
      const [papers, analyses] = await Promise.all([listPapers(signal), listAnalyses(signal)])
      return { papers, analyses: new Map(analyses.items.map((a) => [a.paper_id, a])) }
    },
    [],
  )
  const query = useApiQuery(fetcher)

  return (
    <DocumentLayout>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', tone)}>{getStage(module.stage).name}</span>}
        title={module.name}
        description="Extract a paper's problem, contributions, methods, datasets, metrics, findings, limitations and future work, each linked to the passage it comes from. Comparing papers side by side comes next."
      />
      {query.status === 'loading' && (
        <div aria-hidden="true" className="grid gap-px overflow-hidden rounded-md bg-card shadow-raised">
          {[0, 1, 2].map((i) => (
            <div key={i} className="grid gap-2 px-4 py-3.5">
              <span className="skeleton h-4 w-2/3" />
              <span className="skeleton h-3 w-1/3" />
            </div>
          ))}
          <span className="sr-only" role="status">
            Loading papers
          </span>
        </div>
      )}
      {query.status === 'error' && <ErrorNotice title="Couldn't load your papers" error={query.error} onRetry={query.reload} />}
      {query.status === 'success' && <Papers papers={query.data.papers.items} total={query.data.papers.total} analyses={query.data.analyses} />}
    </DocumentLayout>
  )
}

function Papers({ papers, total, analyses }: { papers: IntelligencePaper[]; total: number; analyses: Map<string, AnalysisSummary> }) {
  const withText = papers.filter((p) => p.file)
  if (withText.length === 0) {
    return (
      <EmptyState
        icon={Layers}
        tone={tone}
        preview="list"
        title="No papers to analyze yet"
        description="Papers you upload to the Library can be analyzed here once their text is extracted."
        actions={
          <Button asChild variant="primary" size="sm">
            <Link to="/library">Upload a paper</Link>
          </Button>
        }
      />
    )
  }
  // Analyzed first (newest analysis first), then the rest in Library order.
  const ordered = [
    ...withText.filter((p) => analyses.has(p.id)).sort((a, b) => analyses.get(b.id)!.generated_at.localeCompare(analyses.get(a.id)!.generated_at)),
    ...withText.filter((p) => !analyses.has(p.id)),
  ]
  return (
    <div className="grid gap-3">
      <ul className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised">
        {ordered.map((paper) => {
          const analysis = analyses.get(paper.id)
          return (
            <li key={paper.id}>
              <Link
                to={`/intelligence/${paper.id}`}
                className="flex items-center gap-4 px-4 py-3.5 no-underline transition-colors hover:bg-card-hover focus-visible:outline-offset-[-2px]"
              >
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 type-subheading text-foreground">{paper.title}</span>
                  <span className="mt-1 block type-meta text-subtle-foreground">
                    {analysis
                      ? `Analyzed ${longDate(analysis.generated_at)}, ${analysis.sections_found} of 10 aspects found${analysis.stale ? ', out of date' : ''}`
                      : 'Not analyzed'}
                  </span>
                </span>
                <AspectBar found={analysis?.sections_found ?? 0} analyzed={!!analysis} stale={!!analysis?.stale} />
              </Link>
            </li>
          )
        })}
      </ul>
      {total > PAPER_LIMIT && (
        <p className="m-0 type-body text-muted-foreground">
          Showing the {PAPER_LIMIT} most recently added. Open any other paper's record in the Library and choose Analyze.
        </p>
      )}
    </div>
  )
}

/** Ten ticks, one per aspect: how much of the analysis found something. Decorative; the text says it in words. */
function AspectBar({ found, analyzed, stale }: { found: number; analyzed: boolean; stale: boolean }) {
  if (!analyzed) return null
  return (
    <span aria-hidden="true" className="hidden shrink-0 items-center gap-0.5 sm:flex">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={cn('h-3 w-1 rounded-full', i < found ? (stale ? 'bg-warning' : STAGE_STYLES.understand.bg) : 'bg-border')} />
      ))}
    </span>
  )
}
