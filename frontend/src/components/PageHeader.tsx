import { cn } from '@/lib/utils'

type PageHeaderProps = {
  title: string
  description?: string
  /** A glyph shown before the context line (e.g. the module's stage-tinted icon tile). */
  icon?: React.ReactNode
  /** Short context above the title, such as the module's stage. */
  meta?: React.ReactNode
  /** Contextual actions aligned with the title (e.g. one primary Button). */
  actions?: React.ReactNode
  className?: string
}

/**
 * The page's title block. Hierarchy: context (type-meta) → title (type-title)
 * → description (type-lead), with actions aligned to the title's baseline row.
 */
export function PageHeader({ title, description, icon, meta, actions, className }: PageHeaderProps) {
  return (
    <header className={cn('mb-10 flex flex-wrap items-end justify-between gap-x-8 gap-y-5', className)}>
      <div className="min-w-0 max-w-reading">
        {(icon || meta) && (
          <div className="mb-5 flex items-center gap-3">
            {icon}
            {meta}
          </div>
        )}
        <h1 className="m-0 type-title text-foreground">{title}</h1>
        {description && <p className="mt-3 mb-0 type-lead text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}
