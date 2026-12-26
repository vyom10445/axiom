import { FlaskConical, Puzzle } from 'lucide-react'
import { useCallback } from 'react'
import { Link } from 'react-router'
import { STAGE_STYLES } from '@/app/modules'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { longDate, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { listWorkspaceExperiments, listWorkspaceGaps } from './api'

const tone = STAGE_STYLES.create.text
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/** The gap analyses of this workspace's papers. They live in Research Gap Intelligence. */
export function WorkspaceGaps({ workspaceId }: { workspaceId: string }) {
  const fetcher = useCallback((signal: AbortSignal) => listWorkspaceGaps(workspaceId, signal), [workspaceId])
  const query = useApiQuery(fetcher)
  return (
    <Section
      id="gaps"
      title="Research gaps"
      description="What this workspace’s papers leave open, each with the passages it rests on."
      action={{ label: 'Find gaps', to: `/gaps?workspace=${encodeURIComponent(workspaceId)}` }}
      query={query}
      empty="No gaps have been looked for across this workspace’s papers yet."
      rows={(gaps) =>
        gaps.map((g) => ({
          id: g.id,
          to: `/gaps/${g.id}`,
          icon: <Puzzle aria-hidden="true" />,
          title: `${plural(g.counts.stated + g.counts.pattern + g.counts.hypothesis, 'possible gap')} across ${plural(g.papers.length, 'paper')}`,
          note: `Found ${longDate(g.generated_at)}${g.stale ? ', before something it used changed' : ''}`,
        }))
      }
    />
  )
}

/** The experiments that belong to this workspace. They live in the Experiment Lab. */
export function WorkspaceExperiments({ workspaceId }: { workspaceId: string }) {
  const fetcher = useCallback((signal: AbortSignal) => listWorkspaceExperiments(workspaceId, signal), [workspaceId])
  const query = useApiQuery(fetcher)
  return (
    <Section
      id="experiments"
      title="Experiments"
      description="What you’re testing for this line of research."
      action={{ label: 'New experiment', to: `/experiment-lab?new=1&workspace=${encodeURIComponent(workspaceId)}` }}
      query={query}
      empty="No experiments in this workspace yet."
      rows={(experiments) =>
        experiments.map((e) => {
          const runs = Object.values(e.runs).reduce((sum, n) => sum + n, 0)
          return {
            id: e.id,
            to: `/experiment-lab/${e.id}`,
            icon: <FlaskConical aria-hidden="true" />,
            title: e.name,
            note: `${runs === 0 ? 'No runs yet' : plural(runs, 'run')}, changed ${timeAgo(e.last_activity_at)}`,
          }
        })
      }
    />
  )
}

type Row = { id: string; to: string; icon: React.ReactNode; title: string; note: string }

function Section<T>({ id, title, description, action, query, empty, rows }: {
  id: string
  title: string
  description: string
  action: { label: string; to: string }
  query: ReturnType<typeof useApiQuery<T[]>>
  empty: string
  rows: (data: T[]) => Row[]
}) {
  return (
    <section aria-labelledby={`${id}-title`} data-section={id} className="mt-10 border-t border-border pt-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="m-0 mb-1 type-heading text-foreground">
            {title}
          </h2>
          <p className="m-0 type-body text-muted-foreground">{description}</p>
        </div>
        <Button asChild variant="secondary" size="sm">
          <Link to={action.to}>{action.label}</Link>
        </Button>
      </div>
      {query.status === 'loading' && <span aria-hidden="true" className="skeleton block h-14 w-full" />}
      {query.status === 'error' && <ErrorNotice size="sm" title={`Couldn't load this workspace's ${title.toLowerCase()}`} error={query.error} onRetry={query.reload} />}
      {query.status === 'success' &&
        (query.data.length === 0 ? (
          <p className="m-0 type-body text-subtle-foreground">{empty}</p>
        ) : (
          <ul role="list" className="m-0 grid list-none grid-cols-1 gap-2 p-0">
            {rows(query.data).map((row) => (
              <li key={row.id}>
                <Link to={row.to} className="surface-interactive flex items-center gap-3 rounded-md px-4 py-3 no-underline">
                  <span className={cn('shrink-0 [&_svg]:size-4', tone)}>{row.icon}</span>
                  <span className="min-w-0">
                    <span className="block type-subheading break-words text-foreground">{row.title}</span>
                    <span className="block type-meta text-subtle-foreground">{row.note}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </section>
  )
}
