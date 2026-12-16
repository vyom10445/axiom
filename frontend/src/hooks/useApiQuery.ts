import { useEffect, useState } from 'react'
import { ApiError } from '../lib/api-client'

/** A request's state. The union makes impossible combinations (e.g. data *and* error) unrepresentable. */
export type QueryState<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: ApiError }

/**
 * Run an API call when the component mounts and track its state.
 * `fetcher` should be a stable function (defined at module level), because a
 * new function on every render would refetch on every render.
 */
export function useApiQuery<T>(fetcher: (signal: AbortSignal) => Promise<T>): QueryState<T> {
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' })

  useEffect(() => {
    // AbortController cancels the request if the component unmounts
    // (React StrictMode mounts, unmounts and re-mounts once in development).
    const controller = new AbortController()

    fetcher(controller.signal)
      .then((data) => setState({ status: 'success', data }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          error: error instanceof ApiError ? error : new ApiError(String(error), 0),
        })
      })

    return () => controller.abort()
  }, [fetcher])

  return state
}
