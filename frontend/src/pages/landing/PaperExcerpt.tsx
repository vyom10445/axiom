import { cn } from '@/lib/utils'

/** A quotation on the paper surface. The words are the paper's own; the mark is ours. */
export type Excerpt = { section?: string; before?: string; marked: string; after?: string; source: string }

export function PaperExcerpt({ excerpt, className, children }: { excerpt: Excerpt; className?: string; children?: React.ReactNode }) {
  return (
    <figure className={cn('m-0 rounded-xs bg-paper px-6 py-7 text-paper-foreground shadow-raised md:px-9 md:py-9', className)}>
      {excerpt.section && <p className="m-0 mb-4 text-base font-semibold text-highlight-foreground">{excerpt.section}</p>}
      <blockquote className="relative m-0 text-base/relaxed text-pretty">
        {excerpt.before} <span className="mark-sweep">{excerpt.marked}</span> {excerpt.after}
        {children}
      </blockquote>
      <figcaption className="mt-6 type-meta">{excerpt.source}</figcaption>
    </figure>
  )
}
