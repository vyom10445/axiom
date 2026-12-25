import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useExperiment, usePlayWhileVisible } from './landing/experiment-store'
import { createInstrument, type Instrument } from './landing/instrument/instrument'
import { AT, frameAt } from './landing/timeline'

// Development-only (registered when import.meta.env.DEV): the instrument in its four states,
// and live beside the state it is drawing.

const STILLS = [
  { state: 'idle', at: 900, text: 'No runs yet. Rings lean every way, beads and core are dark.' },
  { state: 'running', at: 4900, text: 'Two rings step to each run’s settings. A bead lights per result.' },
  { state: 'converging', at: 6480, text: 'All results are in. The rings swing towards one plane.' },
  { state: 'found', at: AT.found + 650, text: 'Rings aligned on the best settings. Its bead and the core turn verdigris.' },
]

/** Plays the loop from its start to `ms`, a frame at a time, then draws once. */
function playTo(instrument: Instrument, ms: number) {
  for (let t = 0; t <= ms; t += 1000 / 60) instrument.update(1 / 60, frameAt(t))
  instrument.render()
}

export function InstrumentPage() {
  useDocumentTitle('Instrument')
  const [stills, setStills] = useState<string[]>([])
  const [poster, setPoster] = useState('')
  useLayoutEffect(() => {
    document.documentElement.dataset.surface = 'gallery'
    return () => {
      delete document.documentElement.dataset.surface
    }
  }, [])
  useEffect(() => {
    let current = true
    void document.fonts.load('500 16px "Atkinson Hyperlegible Mono Variable"').then(() => {
      if (!current) return
      // The hero's picture: the first moment of the loop, see-through, as the live one starts.
      const canvas = document.createElement('canvas')
      const first = createInstrument(canvas)
      first.resize(900, 900, 1)
      playTo(first, 300)
      setPoster(canvas.toDataURL('image/png'))
      first.dispose()
      setStills(
        STILLS.map(({ at }) => {
          const canvas = document.createElement('canvas')
          const instrument = createInstrument(canvas, { background: '#0b0a09' })
          instrument.resize(900, 900, 1)
          playTo(instrument, at)
          const url = canvas.toDataURL('image/png')
          instrument.dispose()
          return url
        }),
      )
    })
    return () => {
      current = false
    }
  }, [])
  return (
    <div className="grid gap-12 bg-background p-8">
      <div className="grid grid-cols-2 gap-px" data-stills={stills.length}>
        {STILLS.map(({ state, text }, i) => (
          <figure key={state} className="m-0">
            {stills[i] && <img src={stills[i]} alt={`The instrument, ${state}`} data-still={state} className="block w-full" />}
            <figcaption className="grid gap-1 px-4 pb-6">
              <span className="type-plate text-foreground">{state}</span>
              <span className="type-body text-muted-foreground">{text}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <Live />
      {poster && <img src={poster} alt="The hero’s picture" data-still="poster" className="w-100" />}
    </div>
  )
}

function Live() {
  const ref = useRef<HTMLCanvasElement>(null)
  const now = useExperiment()
  const latest = useRef(now)
  useEffect(() => {
    latest.current = now
  }, [now])
  usePlayWhileVisible(ref)
  useEffect(() => {
    const instrument = createInstrument(ref.current!)
    instrument.resize(640, 640)
    let last = performance.now()
    let request = requestAnimationFrame(function draw(time) {
      instrument.update(Math.min(time - last, 100) / 1000, latest.current)
      last = time
      instrument.render()
      request = requestAnimationFrame(draw)
    })
    return () => {
      cancelAnimationFrame(request)
      instrument.dispose()
    }
  }, [])
  return (
    <figure className="m-0 grid justify-items-center gap-2">
      <canvas ref={ref} aria-hidden="true" className="size-160" />
      <figcaption className="type-plate text-foreground">
        live: {now.state}, {now.landed} of 15 runs
      </figcaption>
    </figure>
  )
}
