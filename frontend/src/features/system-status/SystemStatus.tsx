import { useApiQuery, type QueryState } from '@/hooks/useApiQuery'
import { cn } from '@/lib/utils'
import { getApiHealth, getDatabaseHealth } from './api'

type StatusRowProps<T> = {
  label: string
  query: QueryState<T>
  detail: (data: T) => string
}

const STATE_LABEL = { loading: 'Checking', success: 'Connected', error: 'Unavailable' } as const

function StatusRow<T>({ label, query, detail }: StatusRowProps<T>) {
  const secondary =
    query.status === 'success'
      ? detail(query.data)
      : query.status === 'error'
        ? query.error.isNetworkError
          ? 'The API is not running. Start the backend to connect.'
          : `The API reported: ${query.error.message} (HTTP ${query.error.status}).`
        : null

  return (
    <li data-check={label.toLowerCase()} title={query.status === 'success' ? detail(query.data) : undefined} className="grid grid-cols-[0.5rem_1fr] items-baseline gap-x-2.5">
      <span
        aria-hidden="true"
        className={cn(
          'relative size-2 translate-y-px rounded-full',
          query.status === 'success' && 'bg-success shadow-[0_0_0_3px_color-mix(in_oklab,var(--success-ink)_18%,transparent)]',
          query.status === 'error' && 'bg-destructive',
          query.status === 'loading' && 'bg-subtle-foreground motion-safe:animate-pulse',
        )}
      />
      <p className="m-0 flex justify-between gap-2 type-meta">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn('font-medium', query.status === 'error' ? 'text-destructive' : 'text-foreground')}>
          {STATE_LABEL[query.status]}
        </span>
      </p>
      {secondary && (
        <p className={cn('col-start-2 m-0 type-meta font-normal text-subtle-foreground', query.status === 'success' && 'sr-only')}>{secondary}</p>
      )}
    </li>
  )
}

/** Live connection status for the API and the database, shown at the foot of the sidebar. */
export function SystemStatus() {
  const api = useApiQuery(getApiHealth)
  const database = useApiQuery(getDatabaseHealth)

  return (
    <section aria-label="System status" className="px-2">
      <div role="status" aria-live="polite">
        <ul role="list" className="m-0 flex list-none flex-col gap-1.5 p-0">
          <StatusRow label="API" query={api} detail={(d) => `Version ${d.version}, ${d.environment}`} />
          <StatusRow
            label="Database"
            query={database}
            detail={(d) => (d.pgvector_version ? `PostgreSQL ${d.postgres_version}, pgvector ${d.pgvector_version}` : `PostgreSQL ${d.postgres_version}, pgvector not installed`)}
          />
        </ul>
      </div>
    </section>
  )
}
