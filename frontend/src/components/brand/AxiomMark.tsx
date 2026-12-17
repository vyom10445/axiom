import { cn } from '@/lib/utils'

/**
 * The Axiom mark: an "A" drawn as a small graph. Two edges meet at an apex
 * node, a crossbar joins them, and the apex is lit in the signal color: from
 * scattered sources to one connected conclusion. The same node-and-edge
 * language is used by the research map on the dashboard.
 */
export function AxiomMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn('size-6 shrink-0', className)}>
      <path d="M12 4.5 5 19.5M12 4.5l7 15M8.1 13h7.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="5" cy="19.5" r="2.1" fill="currentColor" />
      <circle cx="19" cy="19.5" r="2.1" fill="currentColor" />
      <circle cx="12" cy="4.5" r="3" className="fill-primary" />
    </svg>
  )
}

/** Mark + name, set in the expanded display face. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-foreground', className)}>
      <AxiomMark />
      <span className="font-display text-base leading-none font-semibold">Axiom</span>
    </span>
  )
}
