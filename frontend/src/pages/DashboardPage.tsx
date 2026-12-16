import { Link } from 'react-router'
import { MODULES } from '../app/modules'
import { PageHeader } from '../components/PageHeader'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

export function DashboardPage() {
  useDocumentTitle('Dashboard')

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="An AI-powered research and experimentation platform. Ten connected modules, from discovery to experiment."
      />
      <ol className="module-index">
        {MODULES.map((module) => (
          <li key={module.id}>
            <Link to={module.path}>
              <span className="module-index-number">{String(module.number).padStart(2, '0')}</span>
              <span className="module-index-name">{module.name}</span>
              <span className="module-index-summary">{module.summary}</span>
            </Link>
          </li>
        ))}
      </ol>
    </>
  )
}
