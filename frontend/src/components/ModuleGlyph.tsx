import { STAGE_STYLES } from '@/app/modules'
import { cn } from '@/lib/utils'
import type { ModuleDefinition } from '@/types/module'

/** A stage-tinted icon tile: the module's glyph on the raised plane. */
export function ModuleGlyph({ module, size = 'md' }: { module: ModuleDefinition; size?: 'sm' | 'md' }) {
  const Icon = module.icon
  const style = STAGE_STYLES[module.stage]
  return (
    <span
      className={cn(
        'relative grid shrink-0 place-items-center bg-card shadow-raised',
        size === 'md' ? 'size-12 rounded-md [&_svg]:size-6' : 'size-7 rounded-sm [&_svg]:size-4',
        style.text,
      )}
    >
      <span aria-hidden="true" className={cn('absolute inset-0 rounded-[inherit]', style.tint)} />
      <Icon aria-hidden="true" className="relative" />
    </span>
  )
}
