import { Link, useLocation } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { APP_HOME } from '@/app/modules'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'

export function NotFoundPage() {
  useDocumentTitle('Page not found')
  const { pathname } = useLocation()

  return (
    <DocumentLayout>
      <PageHeader title="Page not found" description={`There's no page at ${pathname}. Check the address, or pick a module from the menu.`} />
      <Button asChild variant="secondary">
        <Link to={APP_HOME}>Go to the dashboard</Link>
      </Button>
    </DocumentLayout>
  )
}
