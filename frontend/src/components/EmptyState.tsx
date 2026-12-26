import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

type EmptyStateProps = {
  icon: LucideIcon
  title: string
  description: ReactNode
  /** What to do next: usually one primary and one secondary Button. */
  actions?: React.ReactNode
  /** A faint sketch of what will fill this space. */
  preview?: 'list' | 'timeline' | 'tiles'
  /** Tints the icon with a stage hue class (e.g. STAGE_STYLES.collect.text). */
  tone?: string
  size?: 'md' | 'sm'
  className?: string
}

/**
 * An empty region that says what will be here and how to fill it. A dashed
 * outline marks it as a slot waiting for content, not a finished card; the
 * optional preview sketches the shape of what's coming (it carries no data).
 */
export function EmptyState({ icon: Icon, title, description, actions, preview, tone, size = 'md', className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col rounded-md border border-dashed border-[color-mix(in_oklab,var(--ink)_14%,transparent)]',
        size === 'md' ? 'gap-5 p-6 md:p-8' : 'gap-4 p-5',
        className,
      )}
    >
      {preview && <Preview kind={preview} />}
      <div className="flex items-start gap-4">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-md bg-card shadow-raised [&_svg]:size-4', tone ?? 'text-muted-foreground')}>
          <Icon aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="m-0 type-subheading text-foreground">{title}</p>
          <p className="m-0 mt-1 max-w-reading type-body text-muted-foreground">{description}</p>
          {actions && <div className="mt-4 flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
    </div>
  )
}

const bar = 'h-2 rounded-full bg-[color-mix(in_oklab,var(--ink)_7%,transparent)]'

/** Decorative only: the outline of a future list, timeline or set of tiles. */
function Preview({ kind }: { kind: NonNullable<EmptyStateProps['preview']> }) {
  if (kind === 'tiles') {
    return (
      <div aria-hidden="true" className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid h-16 content-end gap-1.5 rounded-sm bg-[color-mix(in_oklab,var(--ink)_3.5%,transparent)] p-2.5">
            <span className={cn(bar, 'w-3/4')} />
            <span className={cn(bar, 'w-1/2')} />
          </div>
        ))}
      </div>
    )
  }
  return (
    <ul aria-hidden="true" className="m-0 grid list-none gap-3 p-0">
      {[0.9, 0.7, 0.8].map((w, i) => (
        <li key={i} className="flex items-center gap-3" style={{ opacity: 1 - i * 0.28 }}>
          {kind === 'timeline' ? (
            <span className="size-2 shrink-0 rounded-full bg-[color-mix(in_oklab,var(--ink)_14%,transparent)]" />
          ) : (
            <span className="h-7 w-5 shrink-0 rounded-xs bg-[color-mix(in_oklab,var(--ink)_7%,transparent)]" />
          )}
          <span className="grid flex-1 gap-1.5">
            <span className={bar} style={{ width: `${w * 100}%` }} />
            <span className={cn(bar, 'h-1.5')} style={{ width: `${w * 55}%` }} />
          </span>
        </li>
      ))}
    </ul>
  )
}
