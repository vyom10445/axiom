import { cn } from '@/lib/utils'
import type { Paper } from './api'
import { paperStatus, type StatusTone } from './presentation'

const DOT: Record<StatusTone, string> = {
  pending: 'bg-primary motion-safe:animate-pulse',
  done: 'bg-success',
  failed: 'bg-destructive',
}

const TEXT: Record<StatusTone, string> = {
  pending: 'text-primary',
  done: 'text-muted-foreground',
  failed: 'text-destructive',
}

/**
 * A paper's processing state as a dot and a few words. Finished papers stay
 * quiet (muted text); work in progress uses the signal color and pulses; a
 * failure is red. The words always carry the meaning, never the color alone.
 */
export function PaperStatus({ paper, className }: { paper: Paper; className?: string }) {
  const { label, tone } = paperStatus(paper)
  return (
    <span className={cn('inline-flex items-center gap-1.5 type-meta whitespace-nowrap', TEXT[tone], className)}>
      <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', DOT[tone])} />
      {label}
    </span>
  )
}
