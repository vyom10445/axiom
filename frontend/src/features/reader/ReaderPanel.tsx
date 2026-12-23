import { ExternalLink, X } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { longDate } from '@/lib/format'
import type { ReaderPaper } from './api'

const DETECTABLE = ['title', 'authors', 'abstract', 'doi', 'arxiv_id'] as const

/**
 * The panel beside the document: what this paper is. Everything here comes
 * from the paper's record; values filled in automatically are flagged once,
 * because detection is evidence, not fact.
 *
 * The panel is the reader's second column (ReaderLayout); notes, questions and
 * citations will join it as further sections when those features exist.
 */
export function ReaderPanel({ paper, pageCount, recordHref, onClose }: { paper: ReaderPaper; pageCount: number | null; recordHref: string; onClose: () => void }) {
  const detected = DETECTABLE.some((field) => {
    const source = paper.metadata_sources[field]
    return source !== undefined && source !== 'user' && (field === 'authors' ? paper.authors.length > 0 : paper[field] !== null)
  })

  return (
    <div className="grid gap-6 p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="m-0 type-heading break-words text-foreground">{paper.title}</h2>
        <Tooltip label="Hide details">
          <Button variant="ghost" size="icon-sm" aria-label="Hide details" onClick={onClose} className="-mt-0.5 -mr-1.5">
            <X />
          </Button>
        </Tooltip>
      </div>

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

      {paper.abstract && (
        <section aria-labelledby="reader-abstract" className="grid gap-2 border-t border-border pt-5">
          <h3 id="reader-abstract" className="m-0 type-subheading text-foreground">
            Abstract
          </h3>
          <p className="m-0 type-body whitespace-pre-line text-muted-foreground">{paper.abstract}</p>
        </section>
      )}

      <Link to={recordHref} className="justify-self-start rounded-xs type-body text-primary no-underline hover:underline">
        Edit details and workspaces
      </Link>
    </div>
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
