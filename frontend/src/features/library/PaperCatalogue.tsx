import { FolderOpen } from 'lucide-react'
import { Link } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { exactDateTime, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Paper, WorkspaceOption } from './api'
import { PaperStatus } from './PaperStatus'
import { authorLine, missingAuthorsNote } from './presentation'

const panel = 'm-0 list-none overflow-hidden rounded-md bg-card p-0 shadow-raised divide-y divide-border'

type PaperCatalogueProps = {
  papers: readonly Paper[]
  /** To name the workspaces a paper is linked to; null while they load. */
  workspaces: ReadonlyMap<string, WorkspaceOption> | null
  /** Ids uploaded in this view, marked "New" so the result of the action is visible. */
  newIds?: ReadonlySet<string>
  dense?: boolean
}

/**
 * The Library's papers as a catalogue: one raised panel, one row per paper, the
 * way the workspace ledger lists workspaces. Each row is a single link to the
 * paper and reads like a catalogue entry: title, then authors, then the facts
 * about the copy you hold (when it was added, its pages, its workspaces), with
 * the processing state on the right.
 */
export function PaperCatalogue({ papers, workspaces, newIds, dense = false }: PaperCatalogueProps) {
  return (
    <ul className={panel}>
      {papers.map((paper) => (
        <li key={paper.id}>
          <CatalogueRow paper={paper} workspaces={workspaces} isNew={newIds?.has(paper.id) ?? false} dense={dense} />
        </li>
      ))}
    </ul>
  )
}

function CatalogueRow({ paper, workspaces, isNew, dense }: { paper: Paper; workspaces: PaperCatalogueProps['workspaces']; isNew: boolean; dense: boolean }) {
  const pages = paper.file?.page_count
  return (
    <Link
      to={`/library/${paper.id}`}
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 text-foreground no-underline',
        'transition-colors duration-150 hover:bg-card-hover focus-visible:-outline-offset-2',
        dense ? 'gap-y-0.5 px-4 py-3' : 'gap-y-1 px-5 py-4',
      )}
    >
      {/* The badge sits in the title's text flow, so it follows the last word when the title wraps. */}
      <span className={cn('min-w-0 type-subheading', dense ? 'truncate' : 'line-clamp-2')}>
        {paper.title}
        {isNew && (
          <Badge variant="primary" className="ml-2 inline-flex align-[1px]">
            New
          </Badge>
        )}
      </span>
      <PaperStatus paper={paper} />

      <span className={cn('col-span-2 truncate type-body', paper.authors.length ? 'text-muted-foreground' : 'text-subtle-foreground')}>
        {paper.authors.length ? authorLine(paper.authors) : missingAuthorsNote(paper)}
      </span>

      {!dense && (
        <span className="col-span-2 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 type-meta text-subtle-foreground">
          <time dateTime={paper.created_at} title={`Added ${exactDateTime(paper.created_at)}`}>
            Added {timeAgo(paper.created_at)}
          </time>
          {pages != null && <span>{pages === 1 ? '1 page' : `${pages} pages`}</span>}
          {paper.workspace_ids.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 text-muted-foreground">
              <FolderOpen aria-hidden="true" className="size-3" />
              {workspaces?.get(id)?.name ?? 'A workspace'}
            </span>
          ))}
        </span>
      )}
    </Link>
  )
}

/** The catalogue's shape while the first page loads. */
export function PaperCatalogueSkeleton({ rows = 3, dense = false }: { rows?: number; dense?: boolean }) {
  return (
    <ul className={panel} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className={cn('grid gap-2.5', dense ? 'px-4 py-3.5' : 'px-5 py-4.5')}>
          <span className="flex justify-between gap-6">
            <span className="skeleton h-3.5" style={{ width: `${[62, 48, 55][i % 3]}%` }} />
            <span className="skeleton h-3 w-24" />
          </span>
          <span className="skeleton h-3" style={{ width: `${[40, 52, 34][i % 3]}%` }} />
          {!dense && <span className="skeleton h-2.5 w-48" />}
        </li>
      ))}
    </ul>
  )
}
