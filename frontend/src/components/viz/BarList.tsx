import { cn } from '@/lib/utils'
import { NumbersTable } from './NumbersTable'

export type Bar = { id: string; label: string; value: number; note?: string; emphasis?: boolean; /** Steps back, so the others stand out. */ quiet?: boolean; /** Drawn at the bar's end, so a bar of no length still shows where it is. */ mark?: React.ReactNode }

/**
 * Ranked horizontal bars with their labels and values in text (never only the bar's length):
 * one series, so one hue. An optional threshold draws a dashed rule; bars below it are
 * drawn hollow. Hovering a row highlights it.
 */
export function BarList({ title, bars, max = 1, format = (v) => v.toFixed(2), threshold, thresholdLabel, valueLabel }: { title: string; bars: Bar[]; max?: number; format?: (v: number) => string; threshold?: number; thresholdLabel?: string; valueLabel: string }) {
  const pct = (v: number) => `${Math.max(0, Math.min(1, v / max)) * 100}%`
  return (
    <figure className="m-0 grid gap-2" aria-label={title}>
      <ol className="m-0 grid list-none gap-1.5 p-0">
        {bars.map((bar) => {
          const below = threshold !== undefined && bar.value < threshold
          return (
            <li key={bar.id} className={cn('grid grid-cols-[minmax(0,9rem)_1fr_3rem] items-center gap-3 rounded-xs px-1 py-0.5 transition-opacity duration-300 hover:bg-accent', bar.emphasis && 'bg-accent', bar.quiet && 'opacity-35')}>
              <span className={cn('truncate type-meta', bar.emphasis ? 'font-semibold text-foreground' : 'text-muted-foreground')} title={bar.note ?? bar.label}>
                {bar.label}
              </span>
              <span className="relative h-3">
                <span className={cn('absolute inset-y-0 left-0 rounded-r-xs', below ? 'border border-data-1 bg-transparent' : 'bg-data-1')} style={{ width: pct(bar.value) }} />
                {bar.mark && (
                  <span className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2" style={{ left: pct(bar.value) }}>
                    {bar.mark}
                  </span>
                )}
                {threshold !== undefined && <span aria-hidden="true" className="absolute -inset-y-1 border-l border-dashed border-foreground" style={{ left: pct(threshold) }} />}
              </span>
              <span className="text-right type-meta text-foreground tabular-nums">{format(bar.value)}</span>
            </li>
          )
        })}
      </ol>
      {threshold !== undefined && thresholdLabel && <p className="m-0 type-meta text-subtle-foreground">The dashed rule is {thresholdLabel}. Hollow bars fall below it.</p>}
      <NumbersTable caption={title} columns={['', valueLabel]} rows={bars.map((b) => [b.label, format(b.value)])} />
    </figure>
  )
}
