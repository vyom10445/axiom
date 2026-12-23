import { GitCompareArrows, Layers } from 'lucide-react'
import { useCallback, useState } from 'react'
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
import {
  type AnalysisSummary,
  COMPARE_MAX,
  COMPARE_MIN,
  type ComparisonSummary,
  type IntelligencePaper,
  listAnalyses,
  listComparisons,
  listPapers,
  PAPER_LIMIT,
} from './api'
import { PaperMark } from '@/components/PaperMark'

const module = getModule('intelligence')
const tone = STAGE_STYLES[module.stage].text

/**
 * /intelligence: the papers that can be analyzed, and which already are; selecting
 * analyzed papers to compare (built on their stored analyses); earlier comparisons.
 */
export function IntelligenceIndexPage() {
  useDocumentTitle(module.name)
  const fetcher = useCallback(
    async (signal: AbortSignal) => {
      const [papers, analyses, comparisons] = await Promise.all([listPapers(signal), listAnalyses(signal), listComparisons(signal)])
      return { papers, analyses: new Map(analyses.items.map((a) => [a.paper_id, a])), comparisons: comparisons.items }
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
        description="Extract a paper's problem, contributions, methods, datasets, metrics, findings, limitations and future work, each linked to the passage it comes from. Then compare papers: their similarities, differences and conflicting findings, with evidence from each."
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
      {query.status === 'success' && (
        <Papers papers={query.data.papers.items} total={query.data.papers.total} analyses={query.data.analyses} comparisons={query.data.comparisons} />
      )}
    </DocumentLayout>
  )
}

function Papers({
  papers,
  total,
  analyses,
  comparisons,
}: {
  papers: IntelligencePaper[]
  total: number
  analyses: Map<string, AnalysisSummary>
  comparisons: ComparisonSummary[]
}) {
  const [selected, setSelected] = useState<string[]>([]) // in the order chosen: A, B, …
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
  const full = selected.length >= COMPARE_MAX
  const canCompare = selected.length >= COMPARE_MIN

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]))
  }

  return (
    <div className="grid gap-10">
      <section aria-labelledby="papers-title" className="grid gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="papers-title" className="m-0 type-heading text-foreground">
              Papers
            </h2>
            <p className="m-0 mt-1 type-meta text-subtle-foreground">
              {analyses.size >= COMPARE_MIN
                ? `Open a paper's analysis, or select ${COMPARE_MIN} to ${COMPARE_MAX} analyzed papers to compare them.`
                : `Open a paper to analyze it. Once ${COMPARE_MIN} or more are analyzed, you can compare them.`}
            </p>
          </div>
          {analyses.size >= COMPARE_MIN && (
            <div className="flex items-center gap-3">
              <span role="status" className="type-meta text-muted-foreground tabular-nums">
                {selected.length === 0 ? '' : `${selected.length} selected`}
              </span>
              {canCompare ? (
                <Button asChild variant="primary" size="sm">
                  <Link to={`/intelligence/compare?papers=${selected.join(',')}`}>
                    <GitCompareArrows /> Compare
                  </Link>
                </Button>
              ) : (
                <Button variant="primary" size="sm" disabled>
                  <GitCompareArrows /> Compare
                </Button>
              )}
            </div>
          )}
        </div>
        <ul className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised">
          {ordered.map((paper) => {
            const analysis = analyses.get(paper.id)
            const position = selected.indexOf(paper.id)
            return (
              <li key={paper.id} className="flex items-center">
                {analyses.size >= COMPARE_MIN && (
                  <span className="grid w-11 shrink-0 place-items-center self-stretch">
                    {analysis && (
                      <input
                        type="checkbox"
                        checked={position >= 0}
                        disabled={full && position < 0}
                        onChange={() => toggle(paper.id)}
                        aria-label={`Select “${paper.title}” to compare`}
                        className="size-4 cursor-pointer accent-primary disabled:cursor-not-allowed"
                      />
                    )}
                  </span>
                )}
                <Link
                  to={`/intelligence/${paper.id}`}
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-4 py-3.5 pr-4 no-underline transition-colors hover:bg-card-hover focus-visible:outline-offset-[-2px]',
                    analyses.size < COMPARE_MIN && 'pl-4',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 type-subheading text-foreground">{paper.title}</span>
                    <span className="mt-1 block type-meta text-subtle-foreground">
                      {analysis
                        ? `Analyzed ${longDate(analysis.generated_at)}, ${analysis.sections_found} of 10 aspects found${analysis.stale ? ', out of date' : ''}`
                        : 'Not analyzed'}
                    </span>
                  </span>
                  {position >= 0 && <PaperMark letter={'ABCDE'[position]} />}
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
      </section>

      {comparisons.length > 0 && <Comparisons comparisons={comparisons} />}
    </div>
  )
}

/** Earlier comparisons, newest first. */
function Comparisons({ comparisons }: { comparisons: ComparisonSummary[] }) {
  return (
    <section aria-labelledby="comparisons-title" className="grid gap-3">
      <h2 id="comparisons-title" className="m-0 type-heading text-foreground">
        Comparisons
      </h2>
      <ul className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised">
        {comparisons.map((c) => (
          <li key={c.id}>
            <Link
              to={`/intelligence/compare/${c.id}`}
              className="grid gap-1.5 px-4 py-3.5 no-underline transition-colors hover:bg-card-hover focus-visible:outline-offset-[-2px]"
            >
              <span className="grid gap-1">
                {c.papers.map((p) => (
                  <span key={p.letter} className="flex min-w-0 items-center gap-2 type-body text-foreground">
                    <PaperMark letter={p.letter} />
                    <span className="truncate">{p.title}</span>
                  </span>
                ))}
              </span>
              <span className="type-meta text-subtle-foreground">
                Compared {longDate(c.generated_at)}: {countText(c.counts)}
                {c.stale ? ', out of date' : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function countText(counts: ComparisonSummary['counts']): string {
  const part = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  return [
    counts.conflict > 0 ? part(counts.conflict, 'conflicting finding', 'conflicting findings') : null,
    part(counts.difference, 'difference', 'differences'),
    part(counts.similarity, 'similarity', 'similarities'),
  ]
    .filter(Boolean)
    .join(', ')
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
