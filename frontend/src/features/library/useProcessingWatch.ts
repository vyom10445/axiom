import { useEffect, useRef, useState } from 'react'
import { getPaper, isSettled, type Paper } from './api'

/** How often to ask about papers still being processed. Extraction takes ~0.1 s per paper. */
const POLL_INTERVAL_MS = 1500

/** Ids of the papers whose text extraction hasn't finished yet. */
export function pendingIds(papers: readonly Paper[]): string[] {
  return papers.filter((p) => p.file && !isSettled(p.file.processing_status)).map((p) => p.id)
}

/**
 * Poll GET /papers/{id} for each paper still waiting for, or in, text extraction,
 * and hand every fresh copy to `onUpdate`, until all of them have settled.
 *
 * Why polling? Extraction runs as a background task after the upload response,
 * so the browser has to ask again to learn the outcome. Server push (Server-Sent
 * Events or WebSockets) would avoid the repeated requests, but needs more on both
 * sides; for work that takes well under a second, a short poll is enough.
 *
 * One request per pending paper per round. Rounds are chained with setTimeout
 * (not setInterval), so a slow response never overlaps the next round.
 */
export function useProcessingWatch(ids: readonly string[], onUpdate: (paper: Paper) => void) {
  // The latest callback, without restarting the timer whenever the parent re-renders.
  const onUpdateRef = useRef(onUpdate)
  useEffect(() => {
    onUpdateRef.current = onUpdate
  })

  // `round` restarts the effect after each poll, while the ids are still pending.
  const [round, setRound] = useState(0)
  const key = ids.join(',') // a stable dependency: arrays are new on every render

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      const results = await Promise.allSettled(key.split(',').map((id) => getPaper(id, controller.signal)))
      if (controller.signal.aborted) return
      for (const result of results) {
        if (result.status === 'fulfilled') onUpdateRef.current(result.value)
      }
      // A failed round (e.g. the backend restarting) simply tries again next round.
      setRound((n) => n + 1)
    }, POLL_INTERVAL_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [key, round])
}
