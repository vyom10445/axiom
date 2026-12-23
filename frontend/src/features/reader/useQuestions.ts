import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/lib/api-client'
import { askQuestion, type PaperAnswer } from './api'

export type QuestionEntry =
  | { id: number; question: string; status: 'pending' }
  | { id: number; question: string; status: 'answered'; answer: PaperAnswer }
  | { id: number; question: string; status: 'failed'; error: ApiError }

/**
 * The questions asked about this paper while it's open, oldest first.
 *
 * Kept by the Reader, not the panel, so hiding the panel (or jumping to a cited
 * page on a small screen, which closes it) keeps the answers. Nothing is stored on
 * the server: each question is answered on its own (no conversation memory yet),
 * and reopening the paper starts with none.
 */
export function useQuestions(paperId: string) {
  const [entries, setEntries] = useState<QuestionEntry[]>([])
  const nextId = useRef(1)
  const controllers = useRef(new Set<AbortController>())

  // Leaving the paper cancels questions still in flight.
  useEffect(() => {
    const active = controllers.current
    return () => active.forEach((controller) => controller.abort())
  }, [])

  const run = useCallback(
    (id: number, question: string) => {
      const controller = new AbortController()
      controllers.current.add(controller)
      askQuestion(paperId, question, controller.signal)
        .then((answer) => setEntries((all) => all.map((e) => (e.id === id ? { id, question, status: 'answered', answer } : e))))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          const failure = error instanceof ApiError ? error : new ApiError(String(error), 0)
          setEntries((all) => all.map((e) => (e.id === id ? { id, question, status: 'failed', error: failure } : e)))
        })
        .finally(() => controllers.current.delete(controller))
    },
    [paperId],
  )

  const ask = useCallback(
    (question: string) => {
      const id = nextId.current++
      setEntries((all) => [...all, { id, question, status: 'pending' }])
      run(id, question)
    },
    [run],
  )

  const retry = useCallback(
    (id: number) => {
      const entry = entries.find((e) => e.id === id)
      if (!entry) return
      setEntries((all) => all.map((e) => (e.id === id ? { id, question: entry.question, status: 'pending' } : e)))
      run(id, entry.question)
    },
    [entries, run],
  )

  const pending = entries.some((e) => e.status === 'pending')
  return { entries, ask, retry, pending }
}
