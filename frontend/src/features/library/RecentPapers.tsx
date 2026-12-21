import { FileText } from 'lucide-react'
import { Link } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { listPapers } from './api'
import { PaperCatalogue, PaperCatalogueSkeleton } from './PaperCatalogue'

const RECENT_COUNT = 4
const fetchRecent = (signal: AbortSignal) => listPapers(signal, { limit: RECENT_COUNT })

/** The dashboard's "Recent papers" slot: the four most recently added, from the API. */
export function RecentPapers() {
  const query = useApiQuery(fetchRecent)

  if (query.status === 'loading') return <PaperCatalogueSkeleton rows={2} dense />
  if (query.status === 'error') {
    return <ErrorNotice size="sm" title="Couldn't load your papers" error={query.error} onRetry={query.reload} />
  }
  if (query.data.items.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon={FileText}
        tone={STAGE_STYLES.collect.text}
        preview="list"
        title="No papers yet"
        description="Papers you add to your library will be listed here."
        actions={
          <Button asChild size="sm" variant="primary">
            <Link to="/library">Upload a paper</Link>
          </Button>
        }
      />
    )
  }
  return (
    <div className="grid gap-3">
      <PaperCatalogue papers={query.data.items} workspaces={null} dense />
      {query.data.total > RECENT_COUNT && (
        <Link to="/library" className="justify-self-start rounded-xs type-body text-primary no-underline hover:underline">
          All {query.data.total} papers
        </Link>
      )}
    </div>
  )
}
