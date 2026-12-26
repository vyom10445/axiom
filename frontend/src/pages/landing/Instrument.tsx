import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { getExperiment, setPaused, setTravel, useExperiment, usePlayWhileVisible } from './experiment-store'
import { along, between, fadeAt, landedAt, tiltAt } from './instrument/flight'
import poster from './instrument/poster-idle.webp'
import posterAvif560 from './instrument/poster-idle-560.avif'
import posterAvif900 from './instrument/poster-idle-900.avif'
import posterFound from './instrument/poster-found.webp'
import { BEST, brightness, LANDING_ORDER, SWEEP, type SweepRun } from './sweep'

const reducedMotion = '(prefers-reduced-motion: reduce)'

/**
 * The hero's instrument, and the page's one scroll moment. A picture stands in its place from
 * the first paint; the 3D code loads after the page has, and fades in over it. With reduced
 * motion, or without WebGL, the picture is all there is.
 *
 * While the page scrolls towards the live experiment, the rings lie down and fade and the beads
 * become fifteen elements of the page that land on the chart's points. They are elements, not
 * part of the canvas, so they scroll with the page and never lag behind it.
 */
export function Instrument() {
  const stage = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLImageElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const [awake, setAwake] = useState(false)
  usePlayWhileVisible(stage, awake)

  useEffect(() => {
    if (window.matchMedia(reducedMotion).matches) return
    let stop: (() => void) | undefined
    let gone = false
    const load = async () => {
      // The words and pictures come first: the 3D code is larger than all of them together.
      await Promise.allSettled([picture.current?.decode(), document.fonts.ready])
      if (gone) return
      const [{ createInstrument }] = await Promise.all([import('./instrument/instrument'), document.fonts.load('500 16px "Atkinson Hyperlegible Mono Variable"')])
      if (gone || !stage.current || !canvas.current || !layer.current) return
      try {
        stop = run(createInstrument(canvas.current, { plain: window.innerWidth < 640 }), stage.current, canvas.current, layer.current)
        setAwake(true)
      } catch {
        // No WebGL here: the picture stays.
      }
    }
    void load()
    return () => {
      gone = true
      stop?.()
    }
  }, [])

  return (
    <>
      <div ref={stage} aria-hidden="true" data-instrument={awake ? 'live' : 'picture'} className="instrument pointer-events-none">
        <picture className={cn('transition-opacity duration-700', awake && 'opacity-0')}>
          <source media={reducedMotion} srcSet={posterFound} />
          <source type="image/avif" srcSet={`${posterAvif560} 560w, ${posterAvif900} 900w`} sizes="(min-width: 48rem) 35vw, 23rem" />
          <img ref={picture} src={poster} fetchPriority="high" alt="" width={900} height={900} className="block size-full" />
        </picture>
        <canvas ref={canvas} className={cn('transition-opacity duration-700', !awake && 'opacity-0')} />
      </div>
      <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10">
        {LANDING_ORDER.map((run) => (
          <span
            key={run.id}
            className={cn('absolute top-0 left-0 size-2 rounded-full opacity-0', run === BEST ? 'bg-found shadow-[0_0_14px_var(--found)]' : run.diverged ? 'bg-subtle-foreground' : 'bg-foreground shadow-[0_0_10px_rgb(243_238_228/0.35)]')}
          />
        ))}
      </div>
    </>
  )
}

/** Draws while there is something to see, and stops when there isn't. Returns the clean-up. */
function run(instrument: import('./instrument/instrument').Instrument, stage: HTMLElement, canvas: HTMLCanvasElement, layer: HTMLElement) {
  const beads = [...layer.children] as HTMLElement[]
  const places = LANDING_ORDER.map((r) => SWEEP.indexOf(r))
  let visible = false
  let request = 0
  let last = 0
  let busyUntil = 0

  /** From the hero at rest (0) to the chart in the middle of the screen (1). */
  function progress(chart: DOMRect) {
    const box = stage.getBoundingClientRect()
    const scrolled = window.scrollY
    const start = Math.max(0, box.top + scrolled + box.height / 2 - window.innerHeight * 0.8)
    const end = Math.max(start + 1, chart.top + scrolled + chart.height / 2 - window.innerHeight * 0.55)
    return Math.min(1, Math.max(0, (scrolled - start) / (end - start)))
  }

  function fly(p: number) {
    const flying = p > 0 && p < 1
    instrument.showBeads(!flying)
    canvas.style.opacity = p > 0 ? String(fadeAt(p)) : ''
    if (!flying) {
      for (const bead of beads) bead.style.opacity = '0'
      return
    }
    const origin = layer.getBoundingClientRect()
    const box = canvas.getBoundingClientRect()
    // Read every place first, then write: no layout work in between.
    const positions = beads.map((_, i) => {
      const target = document.querySelector(`[data-run-point="${LANDING_ORDER[i].id}"]`)?.getBoundingClientRect()
      if (!target) return null
      const from = instrument.beadAt(places[i])
      const t = along(p, i, beads.length)
      const start = { x: from.x + box.left - origin.left, y: from.y + box.top - origin.top, r: from.r }
      const end = { x: target.left + target.width / 2 - origin.left, y: target.top + target.height / 2 - origin.top, r: target.width / 2 }
      return { ...between(start, end, t, i), t }
    })
    positions.forEach((at, i) => {
      const bead = beads[i]
      const landed = !at || at.t > 0.999
      // Landed: the chart's own point has taken its place.
      bead.style.opacity = landed ? '0' : String(LANDING_ORDER[i].diverged || LANDING_ORDER[i] === BEST ? 1 : 0.35 + brightness(LANDING_ORDER[i]) * 0.65)
      if (at) bead.style.transform = `translate(${at.x - 4}px, ${at.y - 4}px) scale(${at.r / 4})`
    })
  }

  function draw(now: number) {
    request = 0
    const dt = Math.min(now - last, 100) / 1000
    last = now
    const chart = document.querySelector('[data-run-chart]')?.getBoundingClientRect()
    const p = chart ? progress(chart) : 0
    const flying = p > 0 && p < 1
    setTravel(flying ? landedAt(p, beads.length) : null)
    const experiment = getExperiment()
    const drawn = visible && fadeAt(p) > 0
    // In flight the rings are worked out even when they have faded: the beads start from them.
    if (drawn || flying) instrument.update(dt, experiment, { still: experiment.paused || flying, tilt: tiltAt(p) })
    if (drawn) instrument.render()
    fly(p)
    if ((drawn && !experiment.paused) || now < busyUntil) request = requestAnimationFrame(draw)
  }
  /** Something changed: draw for a little longer, so whatever is moving can settle. */
  function wake() {
    busyUntil = performance.now() + 1200
    if (!request) {
      last = performance.now()
      request = requestAnimationFrame(draw)
    }
  }

  const sizes = new ResizeObserver(() => {
    instrument.resize(canvas.clientWidth, canvas.clientHeight)
    wake()
  })
  sizes.observe(canvas)
  const sight = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting
    if (visible) wake()
  })
  sight.observe(stage)
  const pointer = (e: PointerEvent) => {
    if (visible && e.pointerType === 'mouse' && !getExperiment().paused) instrument.lookAt((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1)
  }
  window.addEventListener('scroll', wake, { passive: true })
  window.addEventListener('pointermove', pointer, { passive: true })
  const stopListening = getExperiment.subscribe(() => !request && visible && wake())

  return () => {
    cancelAnimationFrame(request)
    sizes.disconnect()
    sight.disconnect()
    window.removeEventListener('scroll', wake)
    window.removeEventListener('pointermove', pointer)
    stopListening()
    setTravel(null)
    instrument.dispose()
  }
}

/** What the instrument is doing, in words, and what its parts are. The words come from the same store. */
export function InstrumentKey({ className }: { className?: string }) {
  const now = useExperiment()
  const settings = (run: SweepRun) => `${run.optimizer}, learning rate ${run.learningRate}`
  const text = {
    idle: 'Fifteen runs to try',
    running: `Run ${Math.min(now.landed + 1, SWEEP.length)}: ${settings(SWEEP[Math.min(now.landed, SWEEP.length - 1)])}`,
    converging: 'Comparing all fifteen',
    found: `Best: ${settings(BEST)}`,
  }[now.state]
  return (
    <div className={cn('relative z-20 grid justify-items-center gap-3', className)}>
      <div className="flex items-center gap-1">
        <p aria-hidden="true" className={cn('m-0 sm:min-w-[19.5rem] text-center font-mono text-sm tabular-nums', now.state === 'found' ? 'text-found' : 'text-foreground')}>
          {text}
        </p>
        <Button size="icon-sm" variant="ghost" className="motion-reduce:hidden" aria-label={now.paused ? 'Play the instrument' : 'Pause the instrument'} onClick={() => setPaused(!now.paused)}>
          {now.paused ? <Play /> : <Pause />}
        </Button>
      </div>
      <dl className="m-0 grid gap-x-7 gap-y-1.5 type-body text-muted-foreground sm:grid-cols-2 lg:flex [&_dd]:m-0 [&_div]:flex [&_div]:items-center [&_div]:gap-2 [&_dt]:text-foreground">
        <div>
          <Sign className="size-3 border-2 border-input" />
          <dt>Ring</dt>
          <dd>a setting, read at the white mark</dd>
        </div>
        <div>
          <Sign className="size-2 bg-foreground" />
          <dt>Bead</dt>
          <dd>a run, brighter is better</dd>
        </div>
        <div>
          <Sign className="size-2 bg-input" />
          <dt>Dim bead</dt>
          <dd>a run that diverged</dd>
        </div>
        <div>
          <Sign className="size-3 bg-found" />
          <dt>Core</dt>
          <dd>the best result</dd>
        </div>
      </dl>
    </div>
  )
}

const Sign = ({ className }: { className: string }) => (
  <span aria-hidden="true" className="grid w-3 shrink-0 place-items-center">
    <span className={cn('rounded-full', className)} />
  </span>
)
