import { useCallback, useState } from 'react'
import { useToast } from '@/components/feedback/toast-context'
import { ApiError } from '@/lib/api-client'
import { linkOpenAlex } from './api'
import { plural } from './presentation'

export type LinkingState = { running: boolean; done: number; total: number; message: string | null }

const IDLE: LinkingState = { running: false, done: 0, total: 0, message: null }

/**
 * Look papers up in OpenAlex one at a time (one free request each), then refresh the
 * graph. One at a time shows progress and stops at the first failure that would repeat
 * for the rest (OpenAlex limiting requests, or unreachable).
 */
export function useOpenAlexLinking(refresh: () => Promise<void>): [LinkingState, (paperIds: string[]) => void] {
  const [state, setState] = useState<LinkingState>(IDLE)
  const toast = useToast()

  const link = useCallback(
    async (paperIds: string[]) => {
      let found = 0
      let missing = 0
      let stopped: string | null = null
      setState({ running: true, done: 0, total: paperIds.length, message: null })
      for (const [index, id] of paperIds.entries()) {
        try {
          const result = await linkOpenAlex(id)
          if (result.status === 'found') found++
          else missing++
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            missing++ // no identifier to look it up by: nothing to retry
          } else {
            stopped = error instanceof ApiError ? error.message : String(error)
            break
          }
        }
        setState((current) => ({ ...current, done: index + 1 }))
      }
      const summary = [
        found > 0 && `${plural(found, 'paper', 'papers')} found in OpenAlex.`,
        missing > 0 && `${plural(missing, 'paper isn’t', 'papers aren’t')} in OpenAlex.`,
        stopped && `Stopped: ${stopped}`,
      ]
        .filter(Boolean)
        .join(' ')
      try {
        await refresh()
      } catch {
        // The graph keeps its last version; the toast below still reports the lookups.
      }
      setState({ running: false, done: 0, total: 0, message: summary })
      toast({ title: stopped ? 'Lookup stopped' : 'Looked up in OpenAlex', description: summary, tone: stopped ? 'warning' : found > 0 ? 'success' : undefined })
    },
    [refresh, toast],
  )

  return [state, (ids) => void link(ids)]
}
