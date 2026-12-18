import { FolderPlus } from 'lucide-react'
import { Link } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { listWorkspaces } from './api'
import { WorkspaceLedger, WorkspaceLedgerSkeleton } from './WorkspaceLedger'

const RECENT_COUNT = 4
const fetchRecent = (signal: AbortSignal) => listWorkspaces(signal, { limit: RECENT_COUNT })

/** The dashboard's "Workspaces" slot: the four most recently edited, from the API. */
export function RecentWorkspaces() {
  const query = useApiQuery(fetchRecent)

  if (query.status === 'loading') return <WorkspaceLedgerSkeleton rows={2} dense />
  if (query.status === 'error') {
    return <ErrorNotice size="sm" title="Couldn't load your workspaces" error={query.error} onRetry={query.reload} />
  }
  if (query.data.items.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon={FolderPlus}
        tone={STAGE_STYLES.orchestrate.text}
        preview="tiles"
        title="No workspaces yet"
        description="A workspace gathers the sources, notes, experiments and agent runs for one research question. Shortcuts to yours will appear here."
        actions={
          <Button asChild size="sm" variant="secondary">
            <Link to="/workspace">Create a workspace</Link>
          </Button>
        }
      />
    )
  }
  return (
    <div className="grid gap-3">
      <WorkspaceLedger workspaces={query.data.items} dense />
      {query.data.total > RECENT_COUNT && (
        <Link to="/workspace" className="justify-self-start rounded-xs type-body text-primary no-underline hover:underline">
          All {query.data.total} workspaces
        </Link>
      )}
    </div>
  )
}
