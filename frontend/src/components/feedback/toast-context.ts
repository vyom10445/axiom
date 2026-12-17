import { createContext, useContext } from 'react'

export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger'

export type ToastInput = {
  title: string
  description?: string
  tone?: ToastTone
}

export const ToastContext = createContext<((toast: ToastInput) => void) | null>(null)

/**
 * Show a short confirmation or notice: `toast({ title: 'Paper saved' })`.
 * Use it for the outcome of an action the user just took, named with the same
 * verb as the action. Not for errors that need a decision (use a dialog).
 */
export function useToast() {
  const toast = useContext(ToastContext)
  if (!toast) throw new Error('useToast must be used inside <Toaster>')
  return toast
}
