import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { APP_HOME } from '@/app/modules'
import { Button } from '@/components/ui/button'

/** Shown by the router if rendering a page throws, instead of a blank screen. */
export function ErrorPage() {
  const error = useRouteError()
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Unknown error'

  return (
    <main className="max-w-reading px-5 py-12 md:px-10">
      <h1 className="m-0 type-title">This page failed to load</h1>
      <p className="mt-3 text-base text-muted-foreground">
        The error was: <code className="font-mono text-sm text-foreground">{message}</code>. Reload the page to try again.
      </p>
      <Button asChild variant="secondary" className="mt-4">
        <Link to={APP_HOME}>Go to the dashboard</Link>
      </Button>
    </main>
  )
}
