type PageHeaderProps = {
  title: string
  /** Small label above the title, e.g. "Module 03". */
  eyebrow?: string
  description?: string
}

export function PageHeader({ title, eyebrow, description }: PageHeaderProps) {
  return (
    <header className="page-header">
      {eyebrow && <p className="page-eyebrow">{eyebrow}</p>}
      <h1 className="page-title">{title}</h1>
      {description && <p className="page-description">{description}</p>}
    </header>
  )
}
