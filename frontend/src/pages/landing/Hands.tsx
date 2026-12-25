import adam480avif from './art/hand-adam-480.avif'
import adam480webp from './art/hand-adam-480.webp'
import adam747avif from './art/hand-adam-747.avif'
import adam747webp from './art/hand-adam-747.webp'
import god480avif from './art/hand-god-480.avif'
import god480webp from './art/hand-god-480.webp'
import god622avif from './art/hand-god-622.avif'
import god622webp from './art/hand-god-622.webp'
import { cn } from '@/lib/utils'

/**
 * The two hands of Michelangelo's Creation of Adam, each its own layer, with an empty gap
 * between the fingertips. They never touch. `gap` and `arm` are CSS lengths (index.css,
 * `hands`). The layers are 747 and 622 px wide in the source photograph, so don't show them
 * much larger: there is no more detail to give.
 */
export function Hands({ gap, arm, enter = false, alt = '', className, children }: { gap: string; arm: string; enter?: boolean; alt?: string; className?: string; children?: React.ReactNode }) {
  const loading = enter ? 'eager' : 'lazy'
  return (
    <div className={cn('hands', className)} data-enter={enter ? '' : undefined} style={{ '--gap': gap, '--arm': arm } as React.CSSProperties}>
      <picture data-hand="adam">
        <source type="image/avif" srcSet={`${adam480avif} 480w, ${adam747avif} 747w`} sizes={arm} />
        <img src={adam747webp} srcSet={`${adam480webp} 480w, ${adam747webp} 747w`} sizes={arm} width={747} height={247} alt={alt} loading={loading} fetchPriority="low" decoding="async" />
      </picture>
      <picture data-hand="god">
        <source type="image/avif" srcSet={`${god480avif} 480w, ${god622avif} 622w`} sizes={arm} />
        <img src={god622webp} srcSet={`${god480webp} 480w, ${god622webp} 622w`} sizes={arm} width={622} height={254} alt="" loading={loading} fetchPriority="low" decoding="async" />
      </picture>
      {children}
    </div>
  )
}
