type PageHeaderProps = {
  title: string
  description?: string
  /** Actions aligned with the title (e.g. a primary Button). */
  actions?: React.ReactNode
}

/**
 * Page title with an optional description and actions. The title carries the
 * highlighter stroke: it marks where you are, like the current item in the nav.
 */
export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
      <div className="min-w-0">
        <h1 className="m-0 text-3xl font-normal tracking-tight text-foreground md:text-4xl">
          <span className="highlighted">{title}</span>
        </h1>
        {description && <p className="mt-2 mb-0 max-w-reading text-base text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
    </header>
  )
}
