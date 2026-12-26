import { useEffect, useState } from 'react'
import { apiRequest } from '@/lib/api-client'

export type AiUsage = {
  limit: number
  used: number
  remaining: number
  /** When the count starts again (ISO). */
  resets_at: string
}

/**
 * How many of today's AI requests the user has left, or null until it's known.
 * Read again each time `busy` ends, because the work that just finished spent some.
 * The server decides what is allowed; this only tells people beforehand. So if it
 * can't be read, nothing is said and nothing is blocked.
 */
export function useAiUsage(busy = false): AiUsage | null {
  const [usage, setUsage] = useState<AiUsage | null>(null)
  useEffect(() => {
    if (busy) return
    const controller = new AbortController()
    apiRequest<AiUsage>('/ai-usage', { signal: controller.signal })
      .then(setUsage)
      .catch(() => {})
    return () => controller.abort()
  }, [busy])
  return usage
}
