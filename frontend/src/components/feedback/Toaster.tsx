import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { ToastContext, type ToastInput } from './toast-context'

type Toast = ToastInput & { id: number }

const ICON = { neutral: Info, success: CircleCheck, warning: CircleAlert, danger: CircleAlert } as const
const TONE = {
  neutral: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
} as const

const DURATION = 4500
const MAX_VISIBLE = 3

/**
 * Toast notifications, written for Axiom (no dependency: ~80 lines).
 * Toasts appear bottom-right, stack newest-last, and dismiss themselves after
 * 4.5s unless the pointer is over them. They are announced politely by screen
 * readers through a live region that exists before any toast is added
 * (a region created together with its content is often not announced).
 */
export function Toaster({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), [])
  const toast = useCallback((input: ToastInput) => {
    const id = ++nextId.current
    setToasts((list) => [...list, { ...input, id }].slice(-MAX_VISIBLE))
  }, [])

  return (
    <ToastContext value={toast}>
      {children}
      {/* The live region holds the list: a role on the <ol> itself would replace "list". */}
      <div role="status" aria-live="polite" aria-label="Notifications" className="pointer-events-none fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))]">
        <ol role="list" className="m-0 flex list-none flex-col gap-2 p-0">
          {toasts.map((t) => (
            <ToastItem key={t.id} toast={t} dismiss={dismiss} />
          ))}
        </ol>
      </div>
    </ToastContext>
  )
}

function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false)
  const tone = toast.tone ?? 'neutral'
  const Icon = ICON[tone]

  useEffect(() => {
    if (paused) return
    const timer = setTimeout(() => dismiss(toast.id), DURATION)
    return () => clearTimeout(timer)
  }, [paused, dismiss, toast.id])

  return (
    <li
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto flex items-start gap-3 rounded-md bg-popover p-3 pr-2 text-popover-foreground shadow-overlay motion-safe:animate-[toast-in_220ms_var(--ease-spring)]"
    >
      <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', TONE[tone])} />
      <div className="min-w-0 flex-1">
        <p className="m-0 type-subheading">{toast.title}</p>
        {toast.description && <p className="m-0 mt-0.5 type-body text-muted-foreground">{toast.description}</p>}
      </div>
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        aria-label="Dismiss notification"
        className="grid size-6 shrink-0 place-items-center rounded-xs text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground [&_svg]:size-3.5"
      >
        <X />
      </button>
    </li>
  )
}
