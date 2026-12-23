import { createContext, useContext, useEffect, useRef } from 'react'
import type { ParamSpecs, ParamValue, Values } from './params'
import type { VizEntry } from './registry'

export type VizState<S extends ParamSpecs = ParamSpecs> = {
  entry: VizEntry
  specs: S
  values: Values<S>
  set: <K extends keyof S & string>(key: K, value: Values<S>[K]) => void
  setMany: (values: Partial<Values<S>>) => void
  /** Every parameter back to its default, and every `useOnReset` callback run. */
  reset: () => void
  subscribeReset: (callback: () => void) => () => void
}

export const VizContext = createContext<VizState | null>(null)

/** The open visualization's parameters. Pass its specs' type for typed values. */
export function useViz<S extends ParamSpecs>(): VizState<S> {
  const state = useContext(VizContext)
  if (!state) throw new Error('useViz must be used inside a VizProvider')
  return state as unknown as VizState<S>
}

/** Run `callback` when the user resets: for state that isn't a URL parameter (a selected
 * token, edited weights, the playback position). Called from the Reset click itself, so
 * it's an ordinary event-time state update, not an effect. */
export function useOnReset(callback: () => void) {
  const { subscribeReset } = useViz()
  const latest = useRef(callback)
  useEffect(() => {
    latest.current = callback
  })
  useEffect(() => subscribeReset(() => latest.current()), [subscribeReset])
}

export type { ParamValue }
