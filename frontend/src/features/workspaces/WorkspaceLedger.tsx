import { Link } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { Workspace } from './api'
import { exactDateTime, timeAgo } from '@/lib/format'

const panel = 'm-0 list-none overflow-hidden rounded-md bg-card p-0 shadow-raised divide-y divide-border'

type WorkspaceLedgerProps = {
  workspaces: Workspace[]
  /** Ids created in this view, marked "New" so the result of the action is visible. */
  newIds?: ReadonlySet<string>
  /** Compact rows for the dashboard. */
  dense?: boolean
}

/**
 * Workspaces as one ledger: a single raised panel with a row per workspace,
 * rather than a grid of separate cards. Each row is one link to the workspace.
 */
export function WorkspaceLedger({ workspaces, newIds, dense = false }: WorkspaceLedgerProps) {
  return (
    <ul className={panel}>
      {workspaces.map((w) => (
        <li key={w.id}>
          <Link
            to={`/workspace/${w.id}`}
            className={cn(
              'grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-1 text-foreground no-underline',
              'transition-colors duration-150 hover:bg-card-hover focus-visible:-outline-offset-2',
              dense ? 'px-4 py-3' : 'px-5 py-4',
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate type-subheading">{w.name}</span>
              {newIds?.has(w.id) && <Badge variant="primary">New</Badge>}
            </span>
            <time dateTime={w.updated_at} title={`Edited ${exactDateTime(w.updated_at)}`} className="type-meta whitespace-nowrap text-subtle-foreground">
              Edited {timeAgo(w.updated_at)}
            </time>
            {!dense && (
              <span className={cn('col-span-2 line-clamp-1 type-body', w.description ? 'text-muted-foreground' : 'text-subtle-foreground')}>
                {w.description ?? 'No description'}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** The ledger's shape while the first page loads. */
export function WorkspaceLedgerSkeleton({ rows = 3, dense = false }: { rows?: number; dense?: boolean }) {
  return (
    <ul className={panel} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className={cn('grid gap-2.5', dense ? 'px-4 py-3.5' : 'px-5 py-4.5')}>
          <span className="flex justify-between gap-6">
            <span className="skeleton h-3.5" style={{ width: `${[38, 52, 30][i % 3]}%` }} />
            <span className="skeleton h-3 w-20" />
          </span>
          {!dense && <span className="skeleton h-3" style={{ width: `${[70, 58, 64][i % 3]}%` }} />}
        </li>
      ))}
    </ul>
  )
}
