import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { NumberControl } from '@/components/viz/controls'
import { PlaybackBar } from '@/features/visual-lab/ParamControls'
import { formatParam, fromSlider, LOG_STEPS, normalizeNumber, toSlider } from '@/features/visual-lab/params'
import { usePlayback } from '@/features/visual-lab/usePlayback'
import { descend, eigenvalues, maxStableRate, nearestMinimum, SURFACES } from '@/features/visual-lab/viz/gradient-descent/math'
import { SPECS } from '@/features/visual-lab/viz/gradient-descent/spec'
import { SurfacePlot } from '@/features/visual-lab/viz/gradient-descent/SurfacePlot'
import { describe } from '@/features/visual-lab/viz/gradient-descent/verdict'
import { cn } from '@/lib/utils'

const surface = SURFACES.bowl
const K = 10
const RATE = SPECS.rate
const TRY = [
  { rate: 0.02, label: 'Too careful' },
  { rate: 0.15, label: 'Zigzag' },
  { rate: 0.21, label: 'Too far' },
]

/**
 * The Visual Lab's gradient descent, with one control. Same math, same plot, computed live.
 * Bringing it to the front (`active`) draws the descent once: that shows what it does, in
 * answer to the visitor, who can pause it like any other playback.
 */
export default function DescentDemo({ active }: { active: boolean }) {
  const [rate, setRate] = useState<number>(RATE.default)
  const [start, setStart] = useState<readonly [number, number]>([-4, 2])
  const run = useMemo(() => descend(surface, start, rate, 0, K), [start, rate])
  const playback = usePlayback(run.steps.length, `${rate}|${start}`, 15)

  const { play, pause } = playback
  const controls = useRef({ play, pause })
  useEffect(() => {
    controls.current = { play, pause }
  })
  useEffect(() => {
    if (!active) return
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) controls.current.play()
    return () => controls.current.pause()
  }, [active])

  const end = run.steps.at(-1)!
  const nearest = nearestMinimum(surface, run.outcome === 'diverged' ? start : [end.x, end.y], K)
  const [startMax] = eigenvalues(surface.hessian(start[0], start[1], K))
  const verdict = describe(run.outcome, run.steps.length - 1, rate, 0, maxStableRate(nearest.lambdaMax, 0), nearest.lambdaMax, nearest.lambdaMin, startMax, 'bowl')

  return (
    <div className="grid lg:min-h-[37rem] lg:grid-cols-[1fr_25rem]">
      <div className="grid content-center gap-4 bg-muted p-4 md:p-6">
        <div className="mx-auto w-full max-w-[30rem]">
          <SurfacePlot steps={run.steps} t={playback.t} surfaceId="bowl" k={K} minima={surface.minima(K)} onStart={(x, y) => setStart([x, y])} />
        </div>
      </div>
      <div className="grid content-start gap-6 border-t border-border p-5 md:p-6 lg:border-t-0 lg:border-l">
        <div>
          <h3 className="m-0 type-heading text-foreground">Change the learning rate</h3>
          <p className="m-0 mt-1 type-body text-muted-foreground">Every dot is a step computed as you move the slider. Click the surface to start somewhere else.</p>
        </div>
        <NumberControl
          label={RATE.label}
          value={rate}
          display={formatParam(RATE, rate)}
          slider={{ min: 0, max: LOG_STEPS, step: 1, position: (v) => toSlider(RATE, v), valueAt: (p) => fromSlider(RATE, p) }}
          field={{ min: RATE.min, max: RATE.max, step: 'any' }}
          onChange={(v) => setRate(normalizeNumber(RATE, v))}
        />
        <div className="flex flex-wrap gap-2">
          {TRY.map((t) => (
            <Button key={t.rate} size="sm" aria-pressed={rate === t.rate} onClick={() => setRate(t.rate)} className={cn(rate === t.rate && 'ring-1 ring-primary')}>
              {t.label} ({t.rate})
            </Button>
          ))}
        </div>
        <p role="status" className="m-0 min-h-20 type-body text-muted-foreground">
          <strong className={cn('font-semibold', verdict.tone === 'danger' ? 'text-destructive' : verdict.tone === 'warning' ? 'text-warning' : 'text-success')}>{verdict.title}</strong>{' '}
          {verdict.body}
        </p>
        <PlaybackBar playback={playback} label={`Step ${playback.t} of ${playback.last}`} />
        <Link to={`/visual-lab/gradient-descent${rate === RATE.default ? '' : `?rate=${rate}`}`} className="justify-self-start rounded-xs type-body text-primary no-underline hover:underline">
          Open this in the Visual Lab, with the equations
        </Link>
      </div>
    </div>
  )
}
