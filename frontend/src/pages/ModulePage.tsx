import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import type { ModuleDefinition } from '@/types/module'

const LAYOUT_DESCRIPTION: Record<ModuleDefinition['layout'], string> = {
  document: 'a reading and list layout',
  reader: 'a split layout: the paper on one side, notes and questions on the other',
  canvas: 'a full-bleed interactive canvas with floating tools and an inspector',
  console: 'dense panes for runs, logs and metrics',
}

/**
 * Placeholder page shared by all ten modules until each is built.
 * When a module is implemented, its route in app/router.tsx will point at the
 * module's own page in features/<module>/ instead.
 */
export function ModulePage({ module }: { module: ModuleDefinition }) {
  useDocumentTitle(module.name)

  return (
    <DocumentLayout>
      <PageHeader title={module.name} description={module.summary} />
      <div className="flex flex-col items-start gap-3">
        <Badge>Not built yet</Badge>
        <p className="m-0 max-w-reading text-sm text-muted-foreground">
          This module is planned in the product overview. It will use {LAYOUT_DESCRIPTION[module.layout]}.
        </p>
      </div>
    </DocumentLayout>
  )
}
