import { PageHeader } from '../components/PageHeader'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import type { ModuleDefinition } from '../types/module'

/**
 * Placeholder page shared by all ten modules until each is built.
 * When a module is implemented, its route in app/router.tsx will point at the
 * module's own page in features/<module>/ instead.
 */
export function ModulePage({ module }: { module: ModuleDefinition }) {
  useDocumentTitle(module.name)

  return (
    <>
      <PageHeader
        eyebrow={`Module ${String(module.number).padStart(2, '0')}`}
        title={module.name}
        description={module.summary}
      />
      <p className="placeholder-note">Not built yet. This module is planned in docs/PRODUCT_OVERVIEW.md.</p>
    </>
  )
}
