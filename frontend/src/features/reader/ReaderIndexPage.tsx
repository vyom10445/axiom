import { BookOpenText } from 'lucide-react'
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
import { listRecentPapers, RECENT_LIMIT } from './api'

const module = getModule('reader')

/**
 * /reader: choose a paper to read. The Reader has no papers of its own; it opens
 * the Library's. This lists the most recent ones with a PDF; the Library has
 * search and filters for the rest (each paper's record has a Read button).
 */
export function ReaderIndexPage() {
  useDocumentTitle(module.name)
  const query = useApiQuery(listRecentPapers)

  return (
    <DocumentLayout>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', STAGE_STYLES[module.stage].text)}>{getStage(module.stage).name}</span>}
        title={module.name}
        description="Read a paper from your Library page by page, with its details alongside. Choose one to open it."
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
      {query.status === 'success' && <PaperChoices papers={query.data.items} total={query.data.total} />}
    </DocumentLayout>
  )
}

function PaperChoices({ papers, total }: { papers: Awaited<ReturnType<typeof listRecentPapers>>['items']; total: number }) {
  const readable = papers.filter((paper) => paper.file)

  if (readable.length === 0) {
    return (
      <EmptyState
        icon={BookOpenText}
        tone={STAGE_STYLES[module.stage].text}
        preview="list"
        title="Nothing to read yet"
        description="Papers you upload to the Library can be read here."
        actions={
          <Button asChild variant="primary" size="sm">
            <Link to="/library">Upload a paper</Link>
          </Button>
        }
      />
    )
  }

  return (
    <div className="grid gap-3">
      <ul className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised">
        {readable.map((paper) => (
          <li key={paper.id}>
            <Link to={`/reader/${paper.id}`} className="block px-4 py-3.5 no-underline transition-colors hover:bg-card-hover focus-visible:outline-offset-[-2px]">
              <span className="line-clamp-2 type-subheading text-foreground">{paper.title}</span>
              <span className="mt-1 block type-meta text-subtle-foreground">
                {[
                  paper.authors.length > 0 ? paper.authors.slice(0, 3).join(', ') + (paper.authors.length > 3 ? ' and others' : '') : null,
                  paper.file?.page_count ? `${paper.file.page_count} pages` : null,
                  `Added ${longDate(paper.created_at)}`,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {total > RECENT_LIMIT && (
        <p className="m-0 type-body text-muted-foreground">
          Showing the {RECENT_LIMIT} most recently added.{' '}
          <Link to="/library" className="rounded-xs text-primary underline underline-offset-2">
            Find others in the Library
          </Link>
        </p>
      )}
    </div>
  )
}
