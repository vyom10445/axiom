import { ExternalLink, X } from 'lucide-react'
import { useCallback, useRef } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { VisualizationRecommendations } from '@/components/VisualizationRecommendations'
import { useApiQuery } from '@/hooks/useApiQuery'
import { longDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getAnalysis, type ReaderPaper } from './api'

export type PanelView = 'details' | 'ask'

const VIEWS: { id: PanelView; label: string }[] = [
  { id: 'details', label: 'Details' },
  { id: 'ask', label: 'Ask' },
]

/**
 * The reader's side panel: tabs for the paper's details and for questions about it.
 * Both views stay mounted while the panel is open (hidden, not unmounted), so a
 * half-typed question or a scrolled answer list survives switching tabs.
 */
export function ReaderPanel({
  view,
  onViewChange,
  onClose,
  details,
  ask,
}: {
  view: PanelView
  onViewChange: (view: PanelView) => void
  onClose: () => void
  details: React.ReactNode
  ask: React.ReactNode
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([])

  // Arrow keys move between tabs (WAI-ARIA tabs pattern, automatic activation).
  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = (index + step + VIEWS.length) % VIEWS.length
    onViewChange(VIEWS[next].id)
    tabs.current[next]?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="sticky top-0 z-10 flex h-11 shrink-0 items-center gap-1 border-b border-border bg-sheet px-3">
        <div role="tablist" aria-label="Panel" className="flex flex-1 items-center gap-1">
          {VIEWS.map((v, i) => (
            <button
              key={v.id}
              ref={(el) => {
                tabs.current[i] = el
              }}
              type="button"
              role="tab"
              id={`reader-tab-${v.id}`}
              aria-selected={view === v.id}
              aria-controls={`reader-view-${v.id}`}
              tabIndex={view === v.id ? 0 : -1}
              onClick={() => onViewChange(v.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'relative h-11 cursor-pointer px-2 type-body font-medium transition-colors',
                view === v.id
                  ? 'text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:bg-stage-understand'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
        <Tooltip label="Hide the panel">
          <Button variant="ghost" size="icon-sm" aria-label="Hide the panel" onClick={onClose} className="-mr-1">
            <X />
          </Button>
        </Tooltip>
      </div>
      {VIEWS.map((v) => (
        <div key={v.id} role="tabpanel" id={`reader-view-${v.id}`} aria-labelledby={`reader-tab-${v.id}`} hidden={view !== v.id}>
          {v.id === 'details' ? details : ask}
        </div>
      ))}
    </div>
  )
}

const DETECTABLE = ['title', 'authors', 'abstract', 'doi', 'arxiv_id'] as const

/**
 * The panel beside the document: what this paper is. Everything here comes
 * from the paper's record; values filled in automatically are flagged once,
 * because detection is evidence, not fact.
 *
 * Shown in the panel's Details tab; questions are the Ask tab (AskPanel).
 */
export function PaperDetails({ paper, pageCount, recordHref }: { paper: ReaderPaper; pageCount: number | null; recordHref: string }) {
  const filledBy = (field: (typeof DETECTABLE)[number]) => {
    const source = paper.metadata_sources[field]
    const present = field === 'authors' ? paper.authors.length > 0 : paper[field] !== null
    return present ? source : undefined
  }
  const detected = DETECTABLE.some((field) => ['filename', 'pdf_metadata', 'pdf_layout', 'pdf_text'].includes(filledBy(field) ?? ''))
  const record = DETECTABLE.map(filledBy).find((source) => source === 'openalex' || source === 'arxiv')

  return (
    <div className="grid gap-6 p-5">
      <h2 className="m-0 type-heading break-words text-foreground">{paper.title}</h2>

      {paper.authors.length > 0 ? (
        <p className="m-0 -mt-3 type-body text-muted-foreground">{paper.authors.join(', ')}</p>
      ) : (
        <p className="m-0 -mt-3 type-body text-subtle-foreground">No authors recorded</p>
      )}

      <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-2 type-body">
        {paper.publication_year && <Fact term="Year">{paper.publication_year}</Fact>}
        {paper.venue && <Fact term="Venue">{paper.venue}</Fact>}
        {pageCount !== null && <Fact term="Pages">{pageCount}</Fact>}
        {paper.doi && (
          <Fact term="DOI">
            <External href={`https://doi.org/${paper.doi}`}>{paper.doi}</External>
          </Fact>
        )}
        {paper.arxiv_id && (
          <Fact term="arXiv">
            <External href={`https://arxiv.org/abs/${paper.arxiv_id}`}>{paper.arxiv_id}</External>
          </Fact>
        )}
        <Fact term="Added">{longDate(paper.created_at)}</Fact>
      </dl>

      {detected && (
        <p className="m-0 type-meta text-subtle-foreground">
          Some details were filled in automatically, from the PDF or its file name. Check them against the paper, and correct them on its record.
        </p>
      )}
      {record && (
        <p className="m-0 type-meta text-subtle-foreground">
          Details come from {record === 'openalex' ? 'OpenAlex' : 'arXiv'}'s record of this paper, saved from Research Discovery. Correct them on its record if the PDF says otherwise.
        </p>
      )}

      <RelatedVisualizations paperId={paper.id} />

      {paper.abstract && (
        <section aria-labelledby="reader-abstract" className="grid gap-2 border-t border-border pt-5">
          <h3 id="reader-abstract" className="m-0 type-subheading text-foreground">
            Abstract
          </h3>
          <p className="m-0 type-body whitespace-pre-line text-muted-foreground">{paper.abstract}</p>
        </section>
      )}

      <div className="grid gap-1.5">
        <Link to={`/intelligence/${paper.id}`} className="justify-self-start rounded-xs type-body text-primary no-underline hover:underline">
          See its structured analysis
        </Link>
        <Link to={recordHref} className="justify-self-start rounded-xs type-body text-primary no-underline hover:underline">
          Edit details and workspaces
        </Link>
      </div>
    </div>
  )
}

/** Visual Lab suggestions from the stored analysis. Reading it is free; analyzing is the analysis page's job. */
function RelatedVisualizations({ paperId }: { paperId: string }) {
  const fetcher = useCallback((signal: AbortSignal) => getAnalysis(paperId, signal), [paperId])
  const query = useApiQuery(fetcher)
  const analysisHref = `/intelligence/${paperId}`

  if (query.status === 'success') return <VisualizationRecommendations analysis={query.data} compact whyHref={analysisHref} />
  return (
    <section aria-labelledby="viz-recs-compact" className="grid gap-2 border-t border-border pt-5">
      <h3 id="viz-recs-compact" className="m-0 type-subheading text-foreground">
        In the Visual Lab
      </h3>
      {query.status === 'loading' && (
        <p role="status" className="m-0 type-meta text-subtle-foreground">
          Looking for related visualizations
        </p>
      )}
      {query.status === 'error' && query.error.status === 404 && (
        <p className="m-0 type-body text-muted-foreground">
          Visualizations are suggested from the paper’s analysis, and it hasn’t been analyzed yet.{' '}
          <Link to={analysisHref} className="rounded-xs text-primary no-underline hover:underline">
            Analyze it
          </Link>
        </p>
      )}
      {query.status === 'error' && query.error.status !== 404 && (
        <p className="m-0 type-body text-muted-foreground">
          Couldn’t load the paper’s analysis, so no visualizations are suggested.{' '}
          <button type="button" onClick={query.reload} className="rounded-xs text-primary hover:underline">
            Try again
          </button>
        </p>
      )}
    </section>
  )
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-subtle-foreground">{term}</dt>
      <dd className="m-0 min-w-0 text-foreground">{children}</dd>
    </>
  )
}

function External({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-xs break-all text-primary no-underline hover:underline">
      {children}
      <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
    </a>
  )
}
