import { STAGE_STYLES } from '@/app/modules'
import { cn } from '@/lib/utils'
import type { ModuleDefinition, StageId } from '@/types/module'

type Layout = ModuleDefinition['layout']

/** A dashed region of the schematic. */
function Region({ className, label, children }: { className?: string; label?: string; children?: React.ReactNode }) {
  return (
    <div
      className={cn(
        'flex items-start rounded-sm border border-dashed border-[color-mix(in_oklab,var(--ink)_24%,transparent)] bg-card/70 p-2',
        className,
      )}
    >
      {label && <span className="text-xs text-subtle-foreground">{label}</span>}
      {children}
    </div>
  )
}

/** Placeholder lines of text inside a region. */
function Lines({ count, className }: { count: number; className?: string }) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="h-1.5 rounded-full bg-[color-mix(in_oklab,var(--ink)_10%,transparent)]" style={{ width: `${92 - ((i * 23) % 40)}%` }} />
      ))}
    </div>
  )
}

/**
 * A schematic of a module's planned layout archetype, drawn on the measurement
 * grid. Shown on placeholder pages so it's clear what each module will become.
 */
export function ArchetypeBlueprint({ layout, stage }: { layout: Layout; stage: StageId }) {
  const accent = STAGE_STYLES[stage]
  return (
    <div aria-hidden="true" className="relative aspect-[16/9] overflow-hidden rounded-md bg-muted bg-field p-4">
      {layout === 'document' && (
        <div className="flex h-full flex-col gap-3 pr-[28%]">
          <span className={cn('h-3 w-2/5 rounded-full', accent.bg)} />
          <Lines count={3} />
          <Region className="flex-1 flex-col gap-2" label="Content">
            <Lines count={4} className="mt-2 w-full" />
          </Region>
        </div>
      )}
      {layout === 'reader' && (
        <div className="grid h-full grid-cols-[1fr_38%] gap-3">
          <Region className="flex-col gap-2 bg-card" label="Paper">
            <Lines count={7} className="mt-2 w-full" />
            <span className="h-1.5 w-3/5 rounded-full bg-highlight" />
            <Lines count={3} className="w-full" />
          </Region>
          <div className="grid grid-rows-3 gap-3">
            <Region label="Notes" />
            <Region label="Questions" />
            <Region label="Citations" />
          </div>
        </div>
      )}
      {layout === 'canvas' && (
        <div className="relative h-full">
          <svg viewBox="0 0 160 90" className="absolute inset-0 size-full" preserveAspectRatio="none">
            <g className="fill-none stroke-[color-mix(in_oklab,var(--ink)_24%,transparent)]" strokeWidth="0.6">
              <path d="M30 60 L62 32 L98 48 L128 24 M62 32 L70 70 L98 48" />
            </g>
            {[
              [30, 60],
              [62, 32],
              [98, 48],
              [128, 24],
              [70, 70],
            ].map(([x, y]) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="3" className={accent.fill} />
            ))}
          </svg>
          <Region className="absolute top-0 left-0 h-[46%] w-[9%]" />
          <Region className="absolute top-0 right-0 h-[72%] w-[26%]" label="Inspector" />
        </div>
      )}
      {layout === 'console' && (
        <div className="grid h-full grid-cols-[30%_1fr] gap-3">
          <Region className="flex-col gap-2" label="Runs">
            <Lines count={6} className="mt-2 w-full" />
          </Region>
          <div className="grid grid-rows-[1.3fr_1fr] gap-3">
            <Region className="relative" label="Metrics">
              <svg viewBox="0 0 100 40" className="absolute inset-x-2 bottom-2 h-3/5 w-[calc(100%-1rem)]" preserveAspectRatio="none">
                <path d="M0 6 C20 20, 35 28, 55 31 S85 35, 100 36" className={cn('fill-none', accent.stroke)} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              </svg>
            </Region>
            <Region className="flex-col gap-2 font-mono" label="Logs">
              <Lines count={3} className="mt-2 w-full" />
            </Region>
          </div>
        </div>
      )}
    </div>
  )
}
