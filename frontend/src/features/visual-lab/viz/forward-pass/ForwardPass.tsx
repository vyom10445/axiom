import { useMemo, useState } from 'react'
import { BarList } from '@/components/viz/BarList'
import { diverging, sequential } from '@/components/viz/color'
import { Explanation, NumberControl, Readout } from '@/components/viz/controls'
import { Equation } from '@/components/viz/Equation'
import { texNumber } from '@/components/viz/tex'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import { ParamControls, PlaybackBar } from '../../ParamControls'
import { usePlayback } from '../../usePlayback'
import { useOnReset, useViz } from '../../viz-context'
import { PanelSection, VizLayout } from '../../VizLayout'
import { type Activation, ACTIVATIONS, DEFAULT_WEIGHTS, forward, outputMap, type Weights } from './math'
import type { SPECS } from './spec'

/** What can be selected and edited: a weight (layer, to, from) or a bias (layer, neuron). */
type Selection = { kind: 'weight'; layer: 1 | 2; to: number; from: number } | { kind: 'bias'; layer: 1 | 2; neuron: number }

const STEPS = ['The inputs', 'Hidden layer: weighted sums z¹', 'Hidden layer: activations a¹', 'Output layer: logits z²', 'Output: probabilities p'] as const
const RANGE = [-2, 2] as const
const W_MIN = -3
const W_MAX = 3
const f2 = (v: number) => v.toFixed(2)

export default function ForwardPass() {
  const { values, setMany } = useViz<typeof SPECS>()
  const activation = values.activation as Activation
  const [weights, setWeights] = useState<Weights>(DEFAULT_WEIGHTS)
  const [selected, setSelected] = useState<Selection>({ kind: 'weight', layer: 1, to: 0, from: 0 })
  useOnReset(() => {
    setWeights(DEFAULT_WEIGHTS)
    setSelected({ kind: 'weight', layer: 1, to: 0, from: 0 })
  })
  const x = [values.x1, values.x2]
  const pass = forward(weights, x, activation)
  const playback = usePlayback(STEPS.length, `${x}|${activation}|${JSON.stringify(weights)}`, 1.2)
  const step = playback.t
  const map = useMemo(() => outputMap(weights, activation, 36, RANGE), [weights, activation])

  const selectedValue = selected.kind === 'weight' ? weights[selected.layer === 1 ? 'W1' : 'W2'][selected.to][selected.from] : weights[selected.layer === 1 ? 'b1' : 'b2'][selected.neuron]
  function setSelectedValue(v: number) {
    const value = Math.round(Math.min(W_MAX, Math.max(W_MIN, v)) * 100) / 100
    setWeights((w) => {
      const next: Weights = { W1: w.W1.map((r) => [...r]), b1: [...w.b1], W2: w.W2.map((r) => [...r]), b2: [...w.b2] }
      if (selected.kind === 'weight') next[selected.layer === 1 ? 'W1' : 'W2'][selected.to][selected.from] = value
      else next[selected.layer === 1 ? 'b1' : 'b2'][selected.neuron] = value
      return next
    })
  }
  const selectedName =
    selected.kind === 'weight'
      ? `Weight w${sup(selected.layer)} from ${selected.layer === 1 ? `input x${sub(selected.from + 1)}` : `hidden neuron h${sub(selected.from + 1)}`} to ${selected.layer === 1 ? `h${sub(selected.to + 1)}` : `output ${selected.to + 1}`}`
      : `Bias b${sup(selected.layer)} of ${selected.layer === 1 ? `h${sub(selected.neuron + 1)}` : `output ${selected.neuron + 1}`}`

  const stage = (
    <div className="grid gap-5 p-4 md:p-6">
      <div className="rounded-md bg-card p-3 shadow-raised md:p-4">
        <NetworkDiagram weights={weights} pass={pass} step={step} selected={selected} onSelect={setSelected} />
      </div>
      <PlaybackBar playback={playback} label={STEPS[step]} stepName="layer" />
      <div className="grid gap-5 md:grid-cols-2">
        <div className="rounded-md bg-card p-4 shadow-raised">
          <h2 className="m-0 mb-1 type-subheading text-foreground">What the network computes</h2>
          <p className="m-0 mb-3 type-meta text-subtle-foreground">P(class 1) for every input in the square. Drag the point to move the input.</p>
          <OutputMap map={map} x={x} onMove={(x1, x2) => setMany({ x1, x2 })} />
        </div>
        <div className="rounded-md bg-card p-4 shadow-raised">
          <h2 className="m-0 mb-3 type-subheading text-foreground">Output probabilities</h2>
          {step >= 4 ? (
            <BarList title="Output probabilities" valueLabel="probability" bars={pass.p.map((p, i) => ({ id: String(i), label: `Class ${i + 1}`, value: p, emphasis: p === Math.max(...pass.p) }))} />
          ) : (
            <p className="m-0 type-body text-subtle-foreground">Not computed yet: step to the last layer.</p>
          )}
        </div>
      </div>
    </div>
  )

  const layerTex = (() => {
    const m = (rows: number[][]) => String.raw`\begin{pmatrix} ${rows.map((r) => r.map((v) => texNumber(v, 2)).join(' & ')).join(String.raw` \\ `)} \end{pmatrix}`
    const v = (col: number[]) => m(col.map((c) => [c]))
    if (step === 0) return String.raw`x = ${v(x)}`
    if (step === 1) return String.raw`z^{(1)} = W^{(1)}x + b^{(1)} = ${m(weights.W1)} ${v(x)} + ${v(weights.b1)} = ${v(pass.z1)}`
    if (step === 2) return String.raw`a^{(1)} = \sigma\!\left(z^{(1)}\right) = \sigma\!\left(${v(pass.z1)}\right) = ${v(pass.a1)}`
    if (step === 3) return String.raw`z^{(2)} = W^{(2)}a^{(1)} + b^{(2)} = ${m(weights.W2)} ${v(pass.a1)} + ${v(weights.b2)} = ${v(pass.z2)}`
    return String.raw`p_i = \frac{e^{z^{(2)}_i}}{\sum_j e^{z^{(2)}_j}} = ${v(pass.p)}`
  })()

  const panel = (
    <>
      <PanelSection title="Inputs">
        <ParamControls />
      </PanelSection>
      <PanelSection title="Selected in the diagram">
        <NumberControl
          label={selectedName}
          value={selectedValue}
          display={selectedValue.toFixed(2)}
          hint="Select another connection or neuron in the diagram (or Tab to it and press Enter) to change it."
          slider={{ min: W_MIN, max: W_MAX, step: 0.05, position: (v) => v, valueAt: (p) => p }}
          field={{ min: W_MIN, max: W_MAX, step: 0.05 }}
          onChange={setSelectedValue}
        />
        {selected.kind === 'weight' && step >= (selected.layer === 1 ? 1 : 3) && (
          <p className="m-0 type-meta text-subtle-foreground">
            Its contribution here: {f2(selectedValue)} × {f2(selected.layer === 1 ? x[selected.from] : pass.a1[selected.from])} = {f2(selectedValue * (selected.layer === 1 ? x[selected.from] : pass.a1[selected.from]))}
          </p>
        )}
      </PanelSection>
      <PanelSection title={STEPS[step]}>
        <Equation tex={layerTex} />
        {step === 2 && <Equation tex={ACTIVATIONS[activation].tex} />}
        <Readout
          items={[
            { label: 'Hidden z¹', value: pass.z1.map(f2).join(', ') },
            { label: 'Hidden a¹', value: step >= 2 ? pass.a1.map(f2).join(', ') : 'not yet' },
            { label: 'Logits z²', value: step >= 3 ? pass.z2.map(f2).join(', ') : 'not yet' },
            { label: 'Probabilities p', value: step >= 4 ? pass.p.map(f2).join(', ') : 'not yet' },
          ]}
        />
      </PanelSection>
      <Explanation title="The forward pass">
        <p className="m-0">
          Each neuron takes a <strong>weighted sum</strong> of the layer before it plus its bias, z = Σ wⱼ aⱼ + b, then applies a nonlinear <strong>activation</strong> σ. A layer
          does this for all its neurons at once, as a matrix–vector product. The output layer’s sums are <strong>logits</strong>; softmax turns them into probabilities that are
          positive and add up to 1.
        </p>
      </Explanation>
      <Explanation title="Why the activation matters">
        <p className="m-0">
          Without σ, two layers would collapse into one linear map (W²(W¹x) = (W²W¹)x), and the output map could only ever be split by a straight line. With ReLU, a hidden
          neuron whose sum is negative outputs exactly 0 and passes nothing on: watch it go hollow. The map’s bent boundary comes from those on/off regions.
        </p>
      </Explanation>
      <Explanation title="Reading the diagram">
        <p className="m-0">
          A connection’s color is its weight’s sign and its thickness its size. A neuron’s fill is its value on the same scale: <span className="text-foreground">one hue for
          positive, the other for negative, neutral near 0</span>. These weights were set by hand as an example; training would find them with gradient descent.
        </p>
      </Explanation>
    </>
  )

  return <VizLayout stage={stage} panel={panel} />
}

const sub = (n: number) => String(n).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)])
const sup = (n: number) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)])

function NetworkDiagram({ weights, pass, step, selected, onSelect }: { weights: Weights; pass: ReturnType<typeof forward>; step: number; selected: Selection; onSelect: (s: Selection) => void }) {
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  const height = 300
  const r = width < 480 ? 20 : 25
  const cols = [0.12, 0.5, 0.88].map((f) => f * width)
  const rowsY = (n: number) => Array.from({ length: n }, (_, i) => (height * (i + 1)) / (n + 1))
  const layers = [rowsY(2), rowsY(3), rowsY(2)]
  const maxW = Math.max(...weights.W1.flat(), ...weights.W2.flat(), ...[...weights.W1.flat(), ...weights.W2.flat()].map((w) => -w))
  const scale = 2 // node values are colored on a ±2 scale

  // Which values exist at this step.
  const known = { input: true, z1: step >= 1, a1: step >= 2, z2: step >= 3, p: step >= 4 }
  const nodeValue = (layer: number, i: number): { main: string | null; sub: string | null; v: number | null } => {
    if (layer === 0) return { main: f2(pass.x[i]), sub: `x${sub(i + 1)}`, v: pass.x[i] }
    if (layer === 1) return { main: known.a1 ? f2(pass.a1[i]) : known.z1 ? f2(pass.z1[i]) : null, sub: known.a1 ? `z ${f2(pass.z1[i])}` : `h${sub(i + 1)}`, v: known.a1 ? pass.a1[i] : known.z1 ? pass.z1[i] : null }
    return { main: known.p ? f2(pass.p[i]) : known.z2 ? f2(pass.z2[i]) : null, sub: known.p ? `z ${f2(pass.z2[i])}` : `out ${i + 1}`, v: known.p ? pass.p[i] : known.z2 ? pass.z2[i] : null }
  }
  const isSelected = (s: Selection) => JSON.stringify(s) === JSON.stringify(selected)
  const select = (s: Selection) => ({
    role: 'button',
    tabIndex: 0,
    onClick: () => onSelect(s),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onSelect(s)
      }
    },
  })

  const edges: { s: Selection; x1: number; y1: number; x2: number; y2: number; w: number; flowing: boolean; label: string }[] = []
  weights.W1.forEach((row, to) => row.forEach((w, from) => edges.push({ s: { kind: 'weight', layer: 1, to, from }, x1: cols[0], y1: layers[0][from], x2: cols[1], y2: layers[1][to], w, flowing: known.z1, label: `Weight from x${sub(from + 1)} to h${sub(to + 1)}: ${f2(w)}` })))
  weights.W2.forEach((row, to) => row.forEach((w, from) => edges.push({ s: { kind: 'weight', layer: 2, to, from }, x1: cols[1], y1: layers[1][from], x2: cols[2], y2: layers[2][to], w, flowing: known.z2, label: `Weight from h${sub(from + 1)} to output ${to + 1}: ${f2(w)}` })))

  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-label="The network: 2 inputs, 3 hidden neurons, 2 outputs" className="block">
          {['Input', 'Hidden (σ)', 'Output (softmax)'].map((t, i) => (
            <text key={t} x={cols[i]} y={16} textAnchor="middle" className="fill-subtle-foreground type-meta">
              {t}
            </text>
          ))}
          {edges.map((e) => {
            const sel = isSelected(e.s)
            return (
              <g key={JSON.stringify(e.s)} {...select(e.s)} aria-label={e.label} aria-pressed={sel} className="cursor-pointer outline-none [&:focus-visible>line:last-child]:stroke-[var(--ring)]">
                <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="transparent" strokeWidth={12} />
                <line
                  x1={e.x1}
                  y1={e.y1}
                  x2={e.x2}
                  y2={e.y2}
                  style={{ stroke: sel ? 'var(--ink)' : diverging(Math.sign(e.w)) }}
                  strokeWidth={0.75 + 4.25 * (Math.abs(e.w) / Math.max(1e-9, maxW))}
                  strokeOpacity={e.flowing || sel ? 1 : 0.3}
                  strokeDasharray={e.flowing || sel ? undefined : '4 4'}
                />
              </g>
            )
          })}
          {layers.map((ys, layer) =>
            ys.map((cy, i) => {
              const { main, sub: label, v } = nodeValue(layer, i)
              const s: Selection | null = layer === 0 ? null : { kind: 'bias', layer: layer as 1 | 2, neuron: i }
              const sel = s && isSelected(s)
              const off = layer === 1 && known.a1 && pass.a1[i] === 0
              return (
                <g key={`${layer}-${i}`} {...(s ? select(s) : {})} aria-label={s ? `${main ?? '?'} ${off ? 'off (z < 0)' : label}: ${layer === 1 ? 'hidden neuron' : 'output'} ${i + 1}${main ? '' : ', not computed yet'}. Select to change its bias.` : `Input x${sub(i + 1)} = ${main}`} aria-pressed={s ? !!sel : undefined} className={cn(s && 'cursor-pointer outline-none [&:focus-visible>circle]:stroke-[var(--ring)]')}>
                  <circle
                    cx={cols[layer]}
                    cy={cy}
                    r={r}
                    style={{ fill: v === null || off ? 'var(--raised)' : layer === 2 && known.p ? sequential(v) : diverging(v / scale) }}
                    className={cn(sel ? 'stroke-foreground' : 'stroke-input')}
                    strokeWidth={sel ? 2.5 : 1.25}
                    strokeDasharray={v === null || off ? '3 3' : undefined}
                  />
                  <text x={cols[layer]} y={cy} dy="0.32em" textAnchor="middle" className="pointer-events-none fill-foreground type-subheading" style={{ paintOrder: 'stroke', stroke: 'var(--raised)', strokeWidth: 3 }}>
                    {main ?? '?'}
                  </text>{' '}
                  <text x={cols[layer]} y={cy + r + 14} textAnchor="middle" className="pointer-events-none fill-subtle-foreground type-meta">
                    {off ? 'off (z < 0)' : label}
                  </text>
                </g>
              )
            }),
          )}
        </svg>
      )}
    </div>
  )
}

function OutputMap({ map, x, onMove }: { map: number[][]; x: number[]; onMove: (x1: number, x2: number) => void }) {
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  const [dragging, setDragging] = useState(false)
  const size = Math.min(width, 320)
  const n = map.length
  const cell = size / n
  const [lo, hi] = RANGE
  const px = (v: number) => ((v - lo) / (hi - lo)) * size
  const py = (v: number) => ((hi - v) / (hi - lo)) * size
  const toInput = (e: React.PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const round = (v: number) => Math.round(Math.min(hi, Math.max(lo, v)) * 20) / 20
    onMove(round(lo + ((e.clientX - box.left) / size) * (hi - lo)), round(hi - ((e.clientY - box.top) / size) * (hi - lo)))
  }
  return (
    <div ref={ref} className="grid gap-2">
      {width > 0 && (
        <svg width={size} height={size} role="img" aria-label={`Probability of class 1 over inputs from −2 to 2; the input is at (${x[0]}, ${x[1]})`} className="block touch-none">
          {map.map((row, i) => row.map((p, j) => <rect key={`${i}-${j}`} x={j * cell} y={i * cell} width={cell + 0.5} height={cell + 0.5} style={{ fill: sequential(p) }} />))}
          <line x1={px(0)} x2={px(0)} y1={0} y2={size} className="stroke-sheet" strokeOpacity={0.5} />
          <line y1={py(0)} y2={py(0)} x1={0} x2={size} className="stroke-sheet" strokeOpacity={0.5} />
          <circle cx={px(x[0])} cy={py(x[1])} r={7} fill="var(--data-2)" className="stroke-sheet" strokeWidth={2} />
          <rect
            width={size}
            height={size}
            fill="transparent"
            className="cursor-grab"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              setDragging(true)
              toInput(e)
            }}
            onPointerMove={(e) => dragging && toInput(e)}
            onPointerUp={() => setDragging(false)}
          />
        </svg>
      )}
      <div className="flex items-center gap-2 type-meta text-muted-foreground">
        P(class 1) 0
        <span aria-hidden="true" className="flex h-2.5 w-24 overflow-hidden rounded-xs">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="flex-1" style={{ background: sequential(i / 7) }} />
          ))}
        </span>
        1, x₁ across, x₂ up, from −2 to 2
      </div>
    </div>
  )
}
