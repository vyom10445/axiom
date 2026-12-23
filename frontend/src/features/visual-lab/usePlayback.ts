import { useEffect, useRef, useState } from 'react'

/**
 * Steps through a computed sequence (iterates, layers, stages) over time. The animation
 * only *reveals* values that were already computed: frame t shows exactly step t, so
 * motion never stands in for the math.
 *
 * `key` identifies the sequence: when it changes (a parameter moved), playback stops and
 * shows the whole new sequence at once, so a change is seen immediately. Play starts over
 * from 0 when it's at the end.
 */
export function usePlayback(length: number, key: string, stepsPerSecond = 12) {
  const [state, setState] = useState<{ key: string; t: number | null; playing: boolean }>({ key, t: null, playing: false })
  // A new sequence: adjust during render (React's pattern for state derived from props).
  if (state.key !== key) setState({ key, t: null, playing: false })
  const last = Math.max(0, length - 1)
  const t = state.t === null ? last : Math.min(state.t, last)
  const playing = state.playing && state.key === key

  const frame = useRef(0)
  useEffect(() => {
    if (!playing) return
    let previous = performance.now()
    let carry = 0
    const tick = (now: number) => {
      carry += ((now - previous) / 1000) * stepsPerSecond
      previous = now
      const advance = Math.floor(carry)
      carry -= advance
      if (advance > 0) {
        setState((s) => {
          const next = (s.t ?? 0) + advance
          return next >= last ? { ...s, t: null, playing: false } : { ...s, t: next }
        })
      }
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
  }, [playing, last, stepsPerSecond])

  return {
    t,
    last,
    playing,
    atEnd: t === last,
    play: () => setState((s) => ({ ...s, playing: true, t: s.t === null || s.t >= last ? 0 : s.t })),
    pause: () => setState((s) => ({ ...s, playing: false })),
    step: (delta = 1) => setState((s) => ({ ...s, playing: false, t: Math.max(0, Math.min(last, (s.t ?? last) + delta)) })),
    seek: (to: number) => setState((s) => ({ ...s, playing: false, t: Math.max(0, Math.min(last, Math.round(to))) })),
    restart: () => setState((s) => ({ ...s, playing: false, t: 0 })),
    showAll: () => setState((s) => ({ ...s, playing: false, t: null })),
  }
}

export type Playback = ReturnType<typeof usePlayback>
