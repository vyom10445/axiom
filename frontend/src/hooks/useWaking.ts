import { useEffect, useState } from 'react'

const PATIENCE_MS = 5000

/**
 * True once `waiting` has lasted unusually long. A free host stops the API when nobody uses it,
 * and the first visitor after that waits about a minute: worth saying, or it looks broken.
 */
export function useWaking(waiting: boolean): boolean {
  const [long, setLong] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setLong(true), PATIENCE_MS)
    return () => {
      clearTimeout(timer)
      setLong(false)
    }
  }, [waiting])
  return waiting && long
}
