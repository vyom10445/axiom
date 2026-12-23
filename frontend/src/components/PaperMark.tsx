import { cn } from '@/lib/utils'

/** A paper's letter in a comparison or a gap analysis (A, B, …): filled when it's involved, hollow otherwise. */
export function PaperMark({ letter, active = true, className }: { letter: string; active?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid size-5 shrink-0 place-items-center rounded-xs font-display text-xs font-semibold',
        active ? 'bg-foreground text-background' : 'border border-border text-subtle-foreground',
        className,
      )}
    >
      {letter}
    </span>
  )
}
