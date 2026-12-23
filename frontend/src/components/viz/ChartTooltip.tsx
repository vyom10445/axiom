import { cn } from '@/lib/utils'

/**
 * The hover layer's tooltip, positioned inside its chart's `relative` wrapper. It flips to
 * the left of the pointer past the middle, so it never covers the point it describes or
 * leaves the chart. Purely visual: each chart also offers its numbers as a table.
 */
export function ChartTooltip({ x, y, width, children }: { x: number; y: number; width: number; children: React.ReactNode }) {
  const flip = x > width / 2
  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none absolute z-10 grid gap-0.5 rounded-sm bg-popover px-2 py-1.5 type-meta whitespace-nowrap text-popover-foreground shadow-overlay')}
      style={{ left: flip ? undefined : x + 12, right: flip ? width - x + 12 : undefined, top: Math.max(0, y - 12) }}
    >
      {children}
    </div>
  )
}
