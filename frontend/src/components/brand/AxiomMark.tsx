import { cn } from '@/lib/utils'
import { STROKE, TURNSTILE } from './mark'

/**
 * The Axiom mark: an "A" made of two pieces, the logician's turnstile ⊢
 * ("derivable"; with no premises, an axiom) and one long stroke. Always one
 * color, taken from the text around it: never a stage hue, never a gradient.
 */
export function AxiomMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cn('size-6 shrink-0', className)}>
      <path d={STROKE} />
      <path d={TURNSTILE} />
    </svg>
  )
}

/**
 * Mark + name. Everything scales with the font size: set a text-* size to resize the
 * lockup. The negative margins cancel the mark's own padding, so its stem lines up
 * with the text below it and the name sits close.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-[0.32em] font-display text-lg leading-none font-semibold text-foreground', className)}>
      <AxiomMark className="-mx-[0.18em] size-[1.25em]" />
      Axiom
    </span>
  )
}
