import { useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router'
import { defaults, type ParamValue, parseParams, serializeParams } from './params'
import type { VizEntry } from './registry'
import { VizContext, type VizState } from './viz-context'

/**
 * Holds one visualization's parameters. Their values live in the URL query (validated by
 * `parseParams` on every read), so a configuration is a link and Back restores it. Writes
 * replace the history entry: dragging a slider shouldn't fill the history.
 */
export function VizProvider({ entry, children }: { entry: VizEntry; children: React.ReactNode }) {
  const [search, setSearch] = useSearchParams()
  const specs = entry.specs
  const values = useMemo(() => parseParams(specs, search), [specs, search])
  const listeners = useRef(new Set<() => void>())

  const write = useCallback(
    (changes: Record<string, ParamValue>) => {
      // From the live URL, not the last render's: several changes can land between renders.
      const current = new URLSearchParams(window.location.search)
      const next = serializeParams(specs, { ...parseParams(specs, current), ...changes }, current)
      setSearch(next, { replace: true, preventScrollReset: true })
    },
    [specs, setSearch],
  )

  const state = useMemo<VizState>(
    () => ({
      entry,
      specs,
      values,
      set: (key, value) => write({ [key]: value as ParamValue }),
      setMany: (changes) => write(changes as Record<string, ParamValue>),
      reset: () => {
        write(defaults(specs))
        for (const listener of listeners.current) listener()
      },
      subscribeReset: (callback) => {
        listeners.current.add(callback)
        return () => listeners.current.delete(callback)
      },
    }),
    [entry, specs, values, write],
  )

  return <VizContext value={state}>{children}</VizContext>
}
