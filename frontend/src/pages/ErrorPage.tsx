import { isRouteErrorResponse, Link, useRouteError } from 'react-router'

/** Shown by the router if rendering a page throws, instead of a blank screen. */
export function ErrorPage() {
  const error = useRouteError()
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Unknown error'

  return (
    <main className="content">
      <h1 className="page-title">Something went wrong</h1>
      <p className="placeholder-note">{message}</p>
      <p>
        <Link to="/">Back to the dashboard</Link>
      </p>
    </main>
  )
}
