import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

/**
 * Settles its content in, once, when it is reached (index.css, `reveal`). It writes an
 * attribute instead of setting state, so nothing re-renders. The hidden start exists only in
 * a `prefers-reduced-motion: no-preference` rule: with reduced motion there is nothing to
 * undo. Content already above the screen (a reload halfway down, a jump to an anchor) is
 * shown too, and so is anything the keyboard moves into.
 */
export function Reveal({ delay = 0, className, children }: { delay?: number; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1]
        if (!entry.isIntersecting && entry.boundingClientRect.top > 0) return
        element.dataset.shown = ''
        observer.disconnect()
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={ref} className={cn('reveal min-w-0', className)} style={delay ? ({ '--reveal-delay': `${delay}ms` } as React.CSSProperties) : undefined}>
      {children}
    </div>
  )
}
