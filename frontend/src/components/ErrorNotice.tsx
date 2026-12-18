import { CircleAlert, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'

type ErrorNoticeProps = {
  /** What couldn't be done, e.g. "Couldn't load your workspaces". */
  title: string
  error: ApiError
  onRetry?: () => void
  size?: 'md' | 'sm'
  className?: string
}

/**
 * A failed request, in place of the content it should have loaded: what failed,
 * why (as precisely as the error allows) and how to recover. role="alert" so
 * screen readers announce it when it replaces a loading state.
 */
export function ErrorNotice({ title, error, onRetry, size = 'md', className }: ErrorNoticeProps) {
  const reason = error.isNetworkError
    ? `${error.message}. Check that the backend is running on port 8000, then try again.`
    : `${error.message} (HTTP ${error.status}).`

  return (
    <div
      role="alert"
      className={cn(
        'flex items-start gap-4 rounded-md border border-destructive/35 bg-destructive/6',
        size === 'md' ? 'p-5' : 'p-4',
        className,
      )}
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0">
        <p className="m-0 type-subheading text-foreground">{title}</p>
        <p className="m-0 mt-1 type-body text-muted-foreground">{reason}</p>
        {onRetry && (
          <Button size="sm" variant="secondary" className="mt-3" onClick={onRetry}>
            <RotateCw /> Try again
          </Button>
        )}
      </div>
    </div>
  )
}
