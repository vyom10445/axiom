import { contours } from 'd3-contour'
import { scaleLinear } from 'd3-scale'
import { useMemo, useState } from 'react'
import { ChartTooltip } from '@/components/viz/ChartTooltip'
import { sequential } from '@/components/viz/color'
import { ChoiceControl, Explanation, Readout } from '@/components/viz/controls'
import { Equation } from '@/components/viz/Equation'
import { LineChart } from '@/components/viz/LineChart'
import { texNumber } from '@/components/viz/tex'
import { AxisBottom, AxisLeft } from '@/components/viz/Axis'
import { useElementSize } from '@/hooks/useElementSize'
import { ParamControls, PlaybackBar } from '../../ParamControls'
import { usePlayback } from '../../usePlayback'
import { useViz } from '../../viz-context'
import { PanelSection, VizLayout } from '../../VizLayout'
import { descend, eigenvalues, GRAD_TOL, MAX_STEPS, maxStableRate, nearestMinimum, SURFACES, type SurfaceId, type Step } from './math'
import { SPECS, SURFACE_OPTIONS } from './spec'

// A sensible rate and start for each surface, applied when the surface changes (each has a
// very different curvature: the bowl's stable limit is 0.2, the curved valley's 0.002).
const PRESETS: Record<SurfaceId, { rate: number; x0: number; y0: number }> = {
  bowl: { rate: 0.15, x0: -4, y0: 2 },
  'double-well': { rate: 0.1, x0: 0.2, y0: 1.6 },
  rosenbrock: { rate: 0.0015, x0: -1.5, y0: 2 },
}

const GRID = 110
const LEVELS = 16
const fmt = (v: number, d = 3) => (Math.abs(v) >= 1e4 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(2) : v.toFixed(d))

export default function GradientDescent() {
  const { values, setMany } = useViz<typeof SPECS>()
  const surface = SURFACES[values.surface as SurfaceId]
  const k = values.k
  const run = useMemo(() => descend(surface, [values.x0, values.y0], values.rate, values.momentum, k), [surface, values.x0, values.y0, values.rate, values.momentum, k])
  const playback = usePlayback(run.steps.length, `${surface.id}|${k}|${values.rate}|${values.momentum}|${values.x0}|${values.y0}`, 15)
  const t = playback.t
  const current = run.steps[t]
  const next = run.steps[t + 1]

  // Where the descent ends up, and the curvature there: what decides stability.
  const end = run.steps.at(-1)!
  const nearest = nearestMinimum(surface, run.outcome === 'diverged' ? [values.x0, values.y0] : [end.x, end.y], k)
  const limit = maxStableRate(nearest.lambdaMax, values.momentum)
  const [startMax] = eigenvalues(surface.hessian(values.x0, values.y0, k))
  const best = Math.min(...surface.minima(k).map(([x, y]) => surface.loss(x, y, k)))
  const lossCurve = run.steps.map((s, i) => ({ x: i, y: s.loss - best }))

  const verdict = describe(run.outcome, run.steps.length - 1, values.rate, values.momentum, limit, nearest.lambdaMax, nearest.lambdaMin, startMax, surface.id)

  const stage = (
    <div className="grid gap-5 p-4 md:p-6">
      <SurfacePlot steps={run.steps} t={t} surfaceId={surface.id} k={k} onStart={(x, y) => setMany({ x0: x, y0: y })} minima={surface.minima(k)} />
      <PlaybackBar playback={playback} label={`Step ${t} of ${run.steps.length - 1}`} />
      <div className="rounded-md bg-card p-4 shadow-raised">
        <h2 className="m-0 mb-2 type-subheading text-foreground">Loss above the lowest minimum, per step</h2>
        <LineChart
          title="Loss above the lowest minimum at each step, on a logarithmic scale"
          series={[{ id: 'loss', label: 'L − L*', color: 'var(--data-2)', points: lossCurve }]}
          xLabel="step"
          yLabel="L − L*"
          yScale="log"
          height={190}
          marker={t}
          formatX={(v) => String(v)}
          formatY={(v) => fmt(v, 4)}
        />
      </div>
    </div>
  )

  const g = surface.grad(current.x, current.y, k)
  const v = next ? [next.x - current.x, next.y - current.y] : null
  const vec = (a: number, b: number) => String.raw`\begin{pmatrix} ${texNumber(a)} \\ ${texNumber(b)} \end{pmatrix}`
  const update =
    values.momentum === 0
      ? String.raw`\theta_{t+1} = \theta_t - \eta\,\nabla L(\theta_t)`
      : String.raw`v_{t+1} = \beta\, v_t - \eta\,\nabla L(\theta_t), \quad \theta_{t+1} = \theta_t + v_{t+1}`

  const panel = (
    <>
      <PanelSection title="Settings">
        <ChoiceControl
          label="Loss surface"
          value={values.surface}
          options={SURFACE_OPTIONS}
          onChange={(id) => setMany({ surface: id, ...PRESETS[id as SurfaceId] })}
          hint="Changing the surface also sets a learning rate and start that suit it."
        />
        <ParamControls only={['k', 'rate', 'momentum', 'x0', 'y0']} />
      </PanelSection>

      <PanelSection title={`At step ${t}`}>
        <Readout
          items={[
            { label: 'θ = (x, y)', value: `(${fmt(current.x)}, ${fmt(current.y)})` },
            { label: 'Loss L(θ)', value: fmt(current.loss, 4) },
            { label: 'Gradient length ‖∇L‖', value: fmt(current.gradNorm, 4) },
            { label: 'Largest curvature λmax', value: fmt(nearest.lambdaMax, 2) },
            { label: 'Stable while η <', value: fmt(limit, 4), tone: values.rate < limit ? 'success' : 'danger' },
          ]}
        />
        <p className={verdict.tone === 'danger' ? 'm-0 type-body text-destructive' : verdict.tone === 'warning' ? 'm-0 type-body text-warning' : 'm-0 type-body text-foreground'} role="status">
          <strong className="font-semibold">{verdict.title}</strong> {verdict.body}
        </p>
      </PanelSection>

      <PanelSection title="The math">
        <Equation tex={surface.tex} />
        <Equation tex={update} />
        {next && values.momentum === 0 && (
          <Equation tex={String.raw`${vec(next.x, next.y)} = ${vec(current.x, current.y)} - ${texNumber(values.rate)} ${vec(g[0], g[1])}`} />
        )}
        {next && values.momentum > 0 && v && <Equation tex={String.raw`\theta_{${t + 1}} = ${vec(current.x, current.y)} + ${vec(v[0], v[1])} = ${vec(next.x, next.y)}`} />}
        <Equation tex={String.raw`\text{stable near a minimum when } \eta < \frac{2(1+\beta)}{\lambda_{\max}} = ${texNumber(limit, 4)}`} />
      </PanelSection>

      <Explanation title="What you’re seeing">
        <p className="m-0">
          The colors are the loss: each band is a range of L, and the lines between them are contours, points of equal loss. The gradient ∇L points uphill, across the contours; each
          step moves the parameters θ a distance η·‖∇L‖ the other way. Every dot is a step computed from the formula, and Play reveals them in order.
        </p>
      </Explanation>
      <Explanation title="Why the learning rate decides">
        <p className="m-0">
          Near a minimum the loss is close to a bowl whose steepness in each direction is a curvature λ (an eigenvalue of the Hessian). Along that direction one step multiplies
          the distance to the minimum by <strong>1 − ηλ</strong>. If |1 − ηλ| &lt; 1 the distance shrinks; between 1 and 2 for ηλ it shrinks while flipping sides, which is the
          zigzag; past ηλ = 2 it grows every step and the descent diverges. The steepest direction, λmax, sets the limit η &lt; 2/λmax, while the flattest, λmin, sets how slowly
          the rest converges.
        </p>
      </Explanation>
      <Explanation title="Momentum">
        <p className="m-0">
          With momentum, each step keeps a fraction β of the previous one. Along a flat direction the steps add up and speed up; across a narrow valley the back-and-forth parts
          cancel. On a quadratic this raises the stable limit to 2(1 + β)/λmax, but too much momentum overshoots and spirals.
        </p>
      </Explanation>
      <Explanation title="Try this">
        <ul className="m-0 grid gap-1 pl-4">
          <li>On the bowl, set η to 0.19 and then 0.21: the limit is 2/k = 0.2.</li>
          <li>Raise the stretch k with η fixed: a bowl that is steep one way and flat the other is slow to descend.</li>
          <li>On the curved valley, add momentum 0.9 and compare the step count.</li>
          <li>On the two valleys, start at x = 0.2 and then x = −0.2: the start decides which minimum you reach, and the right one is higher.</li>
        </ul>
      </Explanation>
    </>
  )

  return <VizLayout stage={stage} panel={panel} />
}

function describe(outcome: string, steps: number, rate: number, momentum: number, limit: number, lambdaMax: number, lambdaMin: number, startMax: number, surface: SurfaceId) {
  if (outcome === 'diverged') {
    return rate >= limit
      ? { tone: 'danger' as const, title: `Diverged after ${steps} steps.`, body: `η = ${fmt(rate, 4)} is above the limit ${fmt(limit, 4)}: along the steepest direction (λ = ${fmt(lambdaMax, 1)}) each step overshoots further than the last, so the loss grows.` }
      : { tone: 'danger' as const, title: `Diverged after ${steps} steps.`, body: `η is below the limit at the minimum, but the start is far steeper (λ = ${fmt(startMax, 1)} there): the first steps overshoot before the descent reaches gentler ground.` }
  }
  if (outcome === 'converged') {
    const zigzag = momentum === 0 && rate * lambdaMax > 1
    return {
      tone: 'success' as const,
      title: `Converged in ${steps} steps.`,
      body: zigzag
        ? `ηλmax = ${fmt(rate * lambdaMax, 2)} is between 1 and 2, so each step overshoots the valley floor and comes back from the other side: the zigzag. It still shrinks, because |1 − ηλ| < 1.`
        : surface === 'double-well'
          ? 'This is the minimum nearest the start. It is a minimum, but not necessarily the lowest one.'
          : `The gradient’s length fell below ${GRAD_TOL.toExponential(0)}.`,
    }
  }
  return {
    tone: 'warning' as const,
    title: `Still descending after ${MAX_STEPS} steps.`,
    body:
      momentum === 0
        ? `It’s stable, but along the flattest direction (λ = ${fmt(lambdaMin, 2)}) each step only keeps ${fmt(Math.abs(1 - rate * lambdaMin), 4)} of the distance. A larger η, or momentum, would get there sooner.`
        : 'It’s stable but slow here: try a larger η or a different momentum.',
  }
}

/** The loss surface as filled contours, with the path of iterates up to step t. Click or
 * drag to choose the start. */
function SurfacePlot({ steps, t, surfaceId, k, minima, onStart }: { steps: Step[]; t: number; surfaceId: SurfaceId; k: number; minima: readonly (readonly [number, number])[]; onStart: (x: number, y: number) => void }) {
  const surface = SURFACES[surfaceId]
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  const [hover, setHover] = useState<[number, number] | null>(null)
  const [dragging, setDragging] = useState(false)
  const margin = { top: 12, right: 12, bottom: 34, left: 40 }
  const size = Math.max(0, Math.min(width, 620) - margin.left - margin.right)
  const [dx0, dx1] = surface.domain.x
  const [dy0, dy1] = surface.domain.y
  const x = scaleLinear().domain([dx0, dx1]).range([margin.left, margin.left + size])
  const y = scaleLinear().domain([dy0, dy1]).range([margin.top + size, margin.top])

  // Contours on a log-transformed loss, so the bands are even near the minimum too.
  const bands = useMemo(() => {
    const values: number[] = []
    let lo = Infinity
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const v = surface.loss(dx0 + ((dx1 - dx0) * i) / (GRID - 1), dy0 + ((dy1 - dy0) * j) / (GRID - 1), k)
        values.push(v)
        lo = Math.min(lo, v)
      }
    const transformed = values.map((v) => Math.log(v - lo + 1e-3))
    const [tMin, tMax] = [Math.min(...transformed), Math.max(...transformed)]
    const thresholds = Array.from({ length: LEVELS }, (_, i) => tMin + ((tMax - tMin) * i) / LEVELS)
    return contours().size([GRID, GRID]).thresholds(thresholds)(transformed).map((c, i) => ({ geometry: c, t: i / (LEVELS - 1) }))
  }, [surface, k, dx0, dx1, dy0, dy1])

  // d3-contour puts sample i at grid coordinate i + 0.5.
  const gx = (g: number) => x(dx0 + ((g - 0.5) / (GRID - 1)) * (dx1 - dx0))
  const gy = (g: number) => y(dy0 + ((g - 0.5) / (GRID - 1)) * (dy1 - dy0))
  const path = (polygons: number[][][][]) =>
    polygons.map((polygon) => polygon.map((ring) => `M${ring.map(([a, b]) => `${gx(a).toFixed(1)},${gy(b).toFixed(1)}`).join('L')}Z`).join('')).join('')

  const shown = steps.slice(0, t + 1)
  const line = shown.map((s, i) => `${i ? 'L' : 'M'}${x(s.x).toFixed(1)},${y(s.y).toFixed(1)}`).join('')
  const current = steps[t]
  const next = steps[t + 1]

  function toDomain(event: React.PointerEvent<SVGRectElement>): [number, number] {
    const box = event.currentTarget.getBoundingClientRect()
    const px = x.invert(event.clientX - box.left + margin.left)
    const py = y.invert(event.clientY - box.top + margin.top)
    const round = (v: number) => Math.round(v * 20) / 20
    return [round(Math.min(dx1, Math.max(dx0, px))), round(Math.min(dy1, Math.max(dy0, py)))]
  }

  const clip = `clip-${surfaceId}`
  return (
    <div ref={ref} className="relative mx-auto w-full max-w-[38.75rem]">
      {width > 0 && (
        <svg width={size + margin.left + margin.right} height={size + margin.top + margin.bottom} role="img" aria-label={`Loss surface ${surface.name} with ${shown.length} steps of gradient descent drawn on it`} className="block">
          <defs>
            <clipPath id={clip}>
              <rect x={margin.left} y={margin.top} width={size} height={size} />
            </clipPath>
            <marker id="step-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" className="fill-foreground" />
            </marker>
          </defs>
          <g clipPath={`url(#${clip})`}>
            <rect x={margin.left} y={margin.top} width={size} height={size} style={{ fill: sequential(0) }} />
            {bands.map((b, i) => (
              <path key={i} d={path(b.geometry.coordinates)} style={{ fill: sequential(b.t) }} className="stroke-sheet" strokeOpacity={0.35} strokeWidth={0.75} />
            ))}
            {minima.map(([mx, my], i) => (
              <g key={i} transform={`translate(${x(mx)} ${y(my)})`} aria-hidden="true">
                <path d="M-5,-5L5,5M-5,5L5,-5" className="stroke-foreground" strokeWidth={1.5} />
              </g>
            ))}
            <path d={line} fill="none" className="stroke-sheet" strokeWidth={4.5} strokeLinejoin="round" />
            <path d={line} fill="none" stroke="var(--data-2)" strokeWidth={2} strokeLinejoin="round" />
            {shown.map((s, i) => (
              <circle key={i} cx={x(s.x)} cy={y(s.y)} r={i === 0 ? 5 : 2.5} fill={i === 0 ? 'none' : 'var(--data-2)'} stroke={i === 0 ? 'var(--data-2)' : undefined} strokeWidth={i === 0 ? 2 : undefined} />
            ))}
            {next && <line x1={x(current.x)} y1={y(current.y)} x2={x(next.x)} y2={y(next.y)} className="stroke-foreground" strokeWidth={1.5} markerEnd="url(#step-arrow)" />}
            <circle cx={x(current.x)} cy={y(current.y)} r={5.5} fill="var(--data-2)" className="stroke-sheet" strokeWidth={2} />
          </g>
          <AxisBottom scale={x} y={margin.top + size} ticks={5} label="x" />
          <AxisLeft scale={y} x={margin.left} ticks={5} label="y" />
          <rect
            x={margin.left}
            y={margin.top}
            width={size}
            height={size}
            fill="transparent"
            className="cursor-crosshair"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId)
              setDragging(true)
              onStart(...toDomain(event))
            }}
            onPointerMove={(event) => {
              const point = toDomain(event)
              setHover(point)
              if (dragging) onStart(...point)
            }}
            onPointerUp={() => setDragging(false)}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      )}
      {hover && width > 0 && (
        <ChartTooltip x={x(hover[0])} y={y(hover[1])} width={width}>
          <span className="text-muted-foreground">
            ({hover[0].toFixed(2)}, {hover[1].toFixed(2)})
          </span>
          <span>L = {fmt(surface.loss(hover[0], hover[1], k), 4)}</span>
          <span className="text-subtle-foreground">Click to start here</span>
        </ChartTooltip>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1.5 type-meta text-muted-foreground">
        <span className="flex items-center gap-2">
          Lower loss
          <span aria-hidden="true" className="flex h-2.5 w-24 overflow-hidden rounded-xs">
            {Array.from({ length: 8 }, (_, i) => (
              <span key={i} className="flex-1" style={{ background: sequential(i / 7) }} />
            ))}
          </span>
          Higher loss
        </span>
        <span className="flex items-center gap-1.5">
          <svg aria-hidden="true" width="10" height="10" className="stroke-foreground">
            <path d="M1,1L9,9M1,9L9,1" strokeWidth={1.5} />
          </svg>
          A minimum
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-full border-2 border-data-2" />
          The start
        </span>
      </div>
    </div>
  )
}
