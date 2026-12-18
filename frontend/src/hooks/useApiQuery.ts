import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../lib/api-client'

/** A request's state. The union makes impossible combinations (e.g. data *and* error) unrepresentable. */
export type QueryState<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: ApiError }

export type Query<T> = QueryState<T> & {
  /** Fetch again (e.g. the Retry button after an error). Shows the loading state meanwhile. */
  reload: () => void
  /**
   * Replace the data locally, without a request: after a mutation the server
   * already returned the new record, so there's nothing to refetch.
   */
  setData: (update: (current: T) => T) => void
}

type Fetcher<T> = (signal: AbortSignal) => Promise<T>

/** A finished request's outcome, tagged with the request that produced it. */
type Settled<T> = { fetcher: Fetcher<T>; attempt: number; state: QueryState<T> }

/**
 * Run an API call when the component mounts, and again whenever `fetcher`
 * changes, and track its state.
 * `fetcher` must be stable: define it at module level, or wrap it in useCallback
 * with its inputs (e.g. the id in the URL) as dependencies. A new function on
 * every render would refetch on every render.
 *
 * "Loading" is derived, not stored: if the last settled result belongs to a
 * different request (another fetcher, or before a reload), the current request
 * is still running. So the effect only sets state when a response arrives.
 */
export function useApiQuery<T>(fetcher: Fetcher<T>): Query<T> {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<Settled<T> | null>(null)

  useEffect(() => {
    // AbortController cancels the request if the component unmounts or the
    // fetcher changes before it finishes, so a slow old response can't
    // overwrite a newer one (React StrictMode also mounts twice in development).
    const controller = new AbortController()

    fetcher(controller.signal)
      .then((data) => setSettled({ fetcher, attempt, state: { status: 'success', data } }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const apiError = error instanceof ApiError ? error : new ApiError(String(error), 0)
        setSettled({ fetcher, attempt, state: { status: 'error', error: apiError } })
      })

    return () => controller.abort()
  }, [fetcher, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  const setData = useCallback((update: (current: T) => T) => {
    setSettled((s) =>
      s && s.state.status === 'success' ? { ...s, state: { status: 'success', data: update(s.state.data) } } : s,
    )
  }, [])

  const current = settled && settled.fetcher === fetcher && settled.attempt === attempt
  const state: QueryState<T> = current ? settled.state : { status: 'loading' }
  return { ...state, reload, setData }
}
