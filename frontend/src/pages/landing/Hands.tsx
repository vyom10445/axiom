import adam480avif from './art/hand-adam-480.avif'
import adam480webp from './art/hand-adam-480.webp'
import adam884avif from './art/hand-adam-884.avif'
import adam884webp from './art/hand-adam-884.webp'
import god480avif from './art/hand-god-480.avif'
import god480webp from './art/hand-god-480.webp'
import god734avif from './art/hand-god-734.avif'
import god734webp from './art/hand-god-734.webp'
import { cn } from '@/lib/utils'

/**
 * The two hands of Michelangelo's Creation of Adam, each its own layer, with an empty gap
 * between the fingertips. They never touch. `gap` and `arm` are CSS lengths (index.css,
 * `hands`). The layers are 884 and 734 px wide in the source photograph, so don't show them
 * much larger: there is no more detail to give.
 */
export function Hands({ gap, arm, enter = false, alt = '', className, children }: { gap: string; arm: string; enter?: boolean; alt?: string; className?: string; children?: React.ReactNode }) {
  const loading = enter ? 'eager' : 'lazy'
  return (
    <div className={cn('hands', className)} data-enter={enter ? '' : undefined} style={{ '--gap': gap, '--arm': arm } as React.CSSProperties}>
      <picture data-hand="adam">
        <source type="image/avif" srcSet={`${adam480avif} 480w, ${adam884avif} 884w`} sizes={arm} />
        <img src={adam884webp} srcSet={`${adam480webp} 480w, ${adam884webp} 884w`} sizes={arm} width={884} height={306} alt={alt} loading={loading} fetchPriority="low" decoding="async" />
      </picture>
      <picture data-hand="god">
        <source type="image/avif" srcSet={`${god480avif} 480w, ${god734avif} 734w`} sizes={arm} />
        <img src={god734webp} srcSet={`${god480webp} 480w, ${god734webp} 734w`} sizes={arm} width={734} height={329} alt="" loading={loading} fetchPriority="low" decoding="async" />
      </picture>
      {children}
    </div>
  )
}
