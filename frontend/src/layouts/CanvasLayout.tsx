import { cn } from '@/lib/utils'

type CanvasLayoutProps = {
  /** The canvas's own bar: what's open and its actions. */
  toolbar: React.ReactNode
  /** The interactive surface, on the recessed field. */
  stage: React.ReactNode
  /** The inspector: controls, readouts and explanations. */
  panel: React.ReactNode
  panelLabel: string
}

/**
 * Layout archetype "canvas" (docs/DESIGN_SYSTEM.md §8): an interactive surface on the
 * recessed field, with the inspector beside it.
 *
 *   ┌ toolbar ──────────────────────────────────┐
 *   │ stage (field)                  │ inspector │
 *   └────────────────────────────────┴───────────┘
 *
 * ≥ 1024px it fills the sheet's height (`flex: 1 1 0px`, as ReaderLayout explains) and the
 * stage and the inspector scroll on their own, so the controls stay beside what they
 * change. Below, the inspector follows the stage and the page scrolls as one column.
 */
export function CanvasLayout({ toolbar, stage, panel, panelLabel }: CanvasLayoutProps) {
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-[1_1_0px]">
      {toolbar}
      <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row">
        <div className={cn('min-w-0 bg-field lg:flex-1 lg:overflow-y-auto')}>{stage}</div>
        <aside aria-label={panelLabel} className="border-t border-border bg-sheet lg:w-[23rem] lg:shrink-0 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          {panel}
        </aside>
      </div>
    </div>
  )
}
