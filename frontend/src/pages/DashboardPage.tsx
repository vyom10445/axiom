import { Link } from 'react-router'
import { MODULES } from '@/app/modules'
import { PageHeader } from '@/components/PageHeader'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'

// Placeholder: the real dashboard is designed in its own session.
// For now it's an index of the modules, restyled with the design system.
export function DashboardPage() {
  useDocumentTitle('Dashboard')

  return (
    <DocumentLayout>
      <PageHeader
        title="Dashboard"
        description="Discover literature, read it closely, map the field, find open problems and test ideas, all in one place."
      />
      <ul className="m-0 list-none divide-y divide-border p-0">
        {MODULES.map(({ id, path, name, summary, icon: Icon }) => (
          <li key={id}>
            <Link
              to={path}
              className="group flex items-start gap-3 rounded-sm py-3 text-foreground no-underline transition-colors hover:bg-accent/60 md:-mx-3 md:px-3"
            >
              <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{name}</span>
                <span className="block text-sm text-muted-foreground">{summary}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </DocumentLayout>
  )
}
