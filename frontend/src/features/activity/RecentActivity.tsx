import { Activity } from 'lucide-react'
import { Link } from 'react-router'
import { getModule, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useApiQuery } from '@/hooks/useApiQuery'
import { exactDateTime, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { type ActivityKind, listActivity } from './api'

/** What each kind of entry says, and the module page its record opens on. */
const KINDS: Record<ActivityKind, { label: string; moduleId: string; path: (id: string) => string }> = {
  paper_added: { label: 'Added a paper', moduleId: 'library', path: (id) => `/library/${id}` },
  workspace_created: { label: 'Created a workspace', moduleId: 'workspace', path: (id) => `/workspace/${id}` },
  paper_analyzed: { label: 'Analyzed a paper', moduleId: 'intelligence', path: (id) => `/intelligence/${id}` },
  papers_compared: { label: 'Compared papers', moduleId: 'intelligence', path: (id) => `/intelligence/compare/${id}` },
  gaps_found: { label: 'Looked for research gaps', moduleId: 'gaps', path: (id) => `/gaps/${id}` },
  experiment_created: { label: 'Created an experiment', moduleId: 'experiment-lab', path: (id) => `/experiment-lab/${id}` },
  run_completed: { label: 'Completed a run', moduleId: 'experiment-lab', path: (id) => `/experiment-lab/${id}` },
  synthesis_completed: { label: 'Synthesized a workspace', moduleId: 'agents', path: (id) => `/agents/${id}` },
}

/** The dashboard's "Recent activity": the latest entries, derived by the API from stored records. */
export function RecentActivity() {
  const query = useApiQuery(listActivity)

  if (query.status === 'loading') return <span aria-hidden="true" className="skeleton block h-48" />
  if (query.status === 'error') {
    return <ErrorNotice size="sm" title="Couldn't load your activity" error={query.error} onRetry={query.reload} />
  }
  if (query.data.items.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon={Activity}
        preview="timeline"
        title="No activity yet"
        description="Papers you add, analyses, comparisons, experiments and syntheses will be listed here."
      />
    )
  }
  return (
    <ol role="list" className="m-0 grid list-none gap-0.5 rounded-md bg-card p-2 shadow-raised">
      {query.data.items.map((item) => {
        const { label, moduleId, path } = KINDS[item.kind]
        return (
          // One record can appear twice (an experiment and its runs), so the id alone isn't unique.
          <li key={`${item.kind}-${item.id}-${item.at}`}>
            <Link to={path(item.id)} className="flex items-baseline gap-3 rounded-sm px-2.5 py-2 no-underline transition-colors hover:bg-accent">
              <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', STAGE_STYLES[getModule(moduleId).stage].bg)} />
              <span className="min-w-0 flex-1">
                <span className="block type-body text-foreground">{label}</span>
                {item.title && <span className="block truncate type-meta text-muted-foreground">{item.title}</span>}
              </span>
              <time dateTime={item.at} title={exactDateTime(item.at)} className="shrink-0 type-meta text-subtle-foreground">
                {timeAgo(item.at)}
              </time>
            </Link>
          </li>
        )
      })}
    </ol>
  )
}
