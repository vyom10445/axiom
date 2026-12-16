import { Link, useLocation } from 'react-router'
import { PageHeader } from '../components/PageHeader'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

export function NotFoundPage() {
  useDocumentTitle('Page not found')
  const { pathname } = useLocation()

  return (
    <>
      <PageHeader eyebrow="404" title="Page not found" description={`Nothing lives at ${pathname}.`} />
      <p>
        <Link to="/">Back to the dashboard</Link>
      </p>
    </>
  )
}
