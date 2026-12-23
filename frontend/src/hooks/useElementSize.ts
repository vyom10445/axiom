import { useCallback, useState } from 'react'

/**
 * The content-box size of an element, kept current with a ResizeObserver. Returns a
 * callback ref to attach and the size (0 × 0 until the first measurement). Charts use it
 * to draw at their real pixel size instead of scaling a fixed viewBox, so text and line
 * widths stay true at every width.
 */
export function useElementSize<T extends HTMLElement>(): [(node: T | null) => void, { width: number; height: number }] {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const ref = useCallback((node: T | null) => {
    if (!node) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize((current) => (current.width === Math.round(width) && current.height === Math.round(height) ? current : { width: Math.round(width), height: Math.round(height) }))
    })
    observer.observe(node)
    // React 19: a callback ref may return its cleanup.
    return () => observer.disconnect()
  }, [])
  return [ref, size]
}
