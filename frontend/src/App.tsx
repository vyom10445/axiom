import { useEffect, useState } from 'react'
import { getHealth, type HealthResponse } from './lib/api'

// The three states the health check can be in. A union type makes
// impossible combinations (e.g. "loading" *and* "error") unrepresentable.
type HealthState =
  | { kind: 'loading' }
  | { kind: 'ok'; data: HealthResponse }
  | { kind: 'error'; message: string }

function App() {
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' })

  useEffect(() => {
    // AbortController cancels the request if the component unmounts
    // (React StrictMode mounts, unmounts and re-mounts once in development).
    const controller = new AbortController()

    getHealth(controller.signal)
      .then((data) => setHealth({ kind: 'ok', data }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setHealth({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unknown error',
        })
      })

    return () => controller.abort()
  }, [])

  return (
    <main className="shell">
      <h1 className="wordmark">Axiom</h1>
      <p className="tagline">An AI-powered research and experimentation platform.</p>

      <section className="status" aria-labelledby="status-heading">
        <h2 id="status-heading" className="status-heading">System status</h2>
        <p className={`status-line status-${health.kind}`} role="status" aria-live="polite">
          <span className="status-dot" aria-hidden="true" />
          {health.kind === 'loading' && 'Contacting backend…'}
          {health.kind === 'ok' &&
            `Backend connected · ${health.data.service} v${health.data.version} · ${health.data.environment}`}
          {health.kind === 'error' && `Backend unreachable · ${health.message}`}
        </p>
      </section>
    </main>
  )
}

export default App
