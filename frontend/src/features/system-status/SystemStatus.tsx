import { useApiQuery, type QueryState } from '../../hooks/useApiQuery'
import { getApiHealth, getDatabaseHealth } from './api'

type StatusRowProps<T> = {
  label: string
  query: QueryState<T>
  describe: (data: T) => string
}

function StatusRow<T>({ label, query, describe }: StatusRowProps<T>) {
  const text =
    query.status === 'loading'
      ? 'checking…'
      : query.status === 'success'
        ? describe(query.data)
        : query.error.isNetworkError
          ? `unreachable · ${query.error.message}`
          : `error ${query.error.status} · ${query.error.message}`

  return (
    <li className={`status-row status-${query.status}`} data-check={label.toLowerCase()}>
      <span className="status-dot" aria-hidden="true" />
      <span className="status-label">{label}</span>
      <span className="status-text">{text}</span>
    </li>
  )
}

/** Live connection status for the API and the database, shown in the app sidebar. */
export function SystemStatus() {
  const api = useApiQuery(getApiHealth)
  const database = useApiQuery(getDatabaseHealth)

  return (
    <section className="system-status" aria-label="System status">
      <ul role="status" aria-live="polite">
        <StatusRow label="API" query={api} describe={(d) => `v${d.version} · ${d.environment}`} />
        <StatusRow
          label="Database"
          query={database}
          describe={(d) =>
            `PostgreSQL ${d.postgres_version} · ${d.pgvector_version ? `pgvector ${d.pgvector_version}` : 'pgvector missing'}`
          }
        />
      </ul>
    </section>
  )
}
