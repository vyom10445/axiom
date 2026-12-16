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
    <li data-check={label.toLowerCase()} className="grid grid-cols-[0.5rem_1fr] items-baseline gap-x-2.5">
      <span
        aria-hidden="true"
        className={cn(
          'size-2 translate-y-px rounded-full',
          query.status === 'success' && 'bg-success',
          query.status === 'error' && 'bg-destructive',
          query.status === 'loading' && 'bg-subtle-foreground',
        )}
      />
      <p className="m-0 flex justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn('font-medium', query.status === 'error' ? 'text-destructive' : 'text-foreground')}>
          {STATE_LABEL[query.status]}
        </span>
      </p>
      {secondary && <p className="col-start-2 m-0 text-xs text-subtle-foreground">{secondary}</p>}
    </li>
  )
}

/** Live connection status for the API and the database, shown at the foot of the sidebar. */
export function SystemStatus() {
  const api = useApiQuery(getApiHealth)
  const database = useApiQuery(getDatabaseHealth)

  return (
    <section aria-label="System status" className="border-t border-border px-2.5 pt-4">
      <ul role="status" aria-live="polite" className="m-0 flex list-none flex-col gap-3 p-0">
        <StatusRow label="API" query={api} detail={(d) => `Version ${d.version}, ${d.environment}`} />
        <StatusRow
          label="Database"
          query={database}
          detail={(d) => (d.pgvector_version ? `PostgreSQL ${d.postgres_version}, pgvector ${d.pgvector_version}` : `PostgreSQL ${d.postgres_version}, pgvector not installed`)}
        />
      </ul>
    </section>
  )
}
