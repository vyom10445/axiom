import { Suspense, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * Mounts its children shortly before they scroll into view, so a demo's code (D3, the
 * graph layout) loads only for visitors who get there. `className` must reserve the
 * demo's height: the page below doesn't jump when it arrives.
 */
export function WhenNear({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (near || !ref.current) return
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '600px' })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [near])
  return (
    <div ref={ref} className={cn('min-w-0', className)}>
      {near && <Suspense fallback={null}>{children}</Suspense>}
    </div>
  )
}
