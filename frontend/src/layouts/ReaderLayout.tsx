import { cn } from '@/lib/utils'

type ReaderLayoutProps = {
  /** The reader's own bar: what's open and its controls. */
  toolbar: React.ReactNode
  /** The document: the recessed desk with raised pages. Scrolls by itself. */
  children: React.ReactNode
  /** The side panel beside the document (paper details today; notes, questions, citations later). */
  panel?: React.ReactNode
  panelOpen?: boolean
  panelLabel?: string
}

/**
 * Layout archetype "reader" (docs/DESIGN_SYSTEM.md §8): the paper on a raised
 * surface beside a panel. Unlike DocumentLayout it fills the sheet's height,
 * and the document and the panel each scroll on their own.
 *
 *   ┌ toolbar ─────────────────────────────────────┐
 *   │ desk (pages scroll here)        │ panel      │
 *   └─────────────────────────────────┴────────────┘
 *
 * >= 1024px the panel sits beside the desk; below, it slides over the desk's
 * right edge, so the paper keeps the full width when the panel is closed.
 * Below 768px the window scrolls (not the sheet), so the reader takes the
 * viewport height minus the two 48px bars above it.
 *
 * ≥ 768px it fills AppLayout's page column with `flex: 1 1 0px`. Not Tailwind's
 * `flex-1` (`1 1 0%`): that column only has a *min*-height, a percentage basis
 * can't resolve against it and falls back to the content's height, and the
 * desk would grow as tall as the whole document instead of scrolling.
 */
export function ReaderLayout({ toolbar, children, panel, panelOpen = false, panelLabel = 'Paper details' }: ReaderLayoutProps) {
  return (
    <div className="flex h-[calc(100dvh-6rem)] min-h-0 flex-col md:h-auto md:flex-[1_1_0px]">
      {toolbar}
      <div className="relative flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        {panel && panelOpen && (
          <aside
            aria-label={panelLabel}
            className={cn(
              'absolute inset-y-0 right-0 z-10 flex w-[min(22rem,100%)] flex-col overflow-y-auto border-l border-border bg-sheet shadow-overlay',
              'motion-safe:animate-[page-in_180ms_var(--ease-out)] lg:static lg:shadow-none',
            )}
          >
            {panel}
          </aside>
        )}
      </div>
    </div>
  )
}
