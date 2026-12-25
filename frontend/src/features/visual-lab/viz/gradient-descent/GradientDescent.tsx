import { useMemo } from 'react'
import { ChoiceControl, Explanation, Readout } from '@/components/viz/controls'
import { Equation } from '@/components/viz/Equation'
import { LineChart } from '@/components/viz/LineChart'
import { texNumber } from '@/components/viz/tex'
import { ParamControls, PlaybackBar } from '../../ParamControls'
import { usePlayback } from '../../usePlayback'
import { useViz } from '../../viz-context'
import { PanelSection, VizLayout } from '../../VizLayout'
import { descend, eigenvalues, maxStableRate, nearestMinimum, SURFACES, type SurfaceId } from './math'
import { SPECS, SURFACE_OPTIONS } from './spec'
import { SurfacePlot } from './SurfacePlot'
import { describe, fmt } from './verdict'

// A sensible rate and start for each surface, applied when the surface changes (each has a
// very different curvature: the bowl's stable limit is 0.2, the curved valley's 0.002).
const PRESETS: Record<SurfaceId, { rate: number; x0: number; y0: number }> = {
  bowl: { rate: 0.15, x0: -4, y0: 2 },
  'double-well': { rate: 0.1, x0: 0.2, y0: 1.6 },
  rosenbrock: { rate: 0.0015, x0: -1.5, y0: 2 },
}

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
