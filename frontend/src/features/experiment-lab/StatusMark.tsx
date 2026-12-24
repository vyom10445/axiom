import { CircleCheck, CircleDashed, CircleDot, CircleSlash, CircleX, Hourglass, type LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { RunStatus } from './types'
import { STATUS_LABEL } from './presentation'

const STATUS: Record<RunStatus, { icon: LucideIcon; variant: 'neutral' | 'primary' | 'success' | 'danger' }> = {
  planned: { icon: CircleDashed, variant: 'neutral' },
  queued: { icon: Hourglass, variant: 'neutral' },
  running: { icon: CircleDot, variant: 'primary' },
  completed: { icon: CircleCheck, variant: 'success' },
  failed: { icon: CircleX, variant: 'danger' },
  cancelled: { icon: CircleSlash, variant: 'neutral' },
}

/** A run's status (reported, or from its execution): an icon and its name, never color alone. */
export function StatusMark({ status }: { status: RunStatus }) {
  const { icon: Icon, variant } = STATUS[status]
  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {STATUS_LABEL[status]}
    </Badge>
  )
}
