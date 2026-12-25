import { contours } from 'd3-contour'
import { scaleLinear } from 'd3-scale'
import { useMemo, useState } from 'react'
import { AxisBottom, AxisLeft } from '@/components/viz/Axis'
import { ChartTooltip } from '@/components/viz/ChartTooltip'
import { sequential } from '@/components/viz/color'
import { useElementSize } from '@/hooks/useElementSize'
import { SURFACES, type Step, type SurfaceId } from './math'
import { fmt } from './verdict'

const GRID = 110
const LEVELS = 16

/** The loss surface as filled contours, with the path of iterates up to step t. Click or
 * drag to choose the start. */
export function SurfacePlot({ steps, t, surfaceId, k, minima, onStart }: { steps: Step[]; t: number; surfaceId: SurfaceId; k: number; minima: readonly (readonly [number, number])[]; onStart: (x: number, y: number) => void }) {
  const surface = SURFACES[surfaceId]
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  const [hover, setHover] = useState<[number, number] | null>(null)
  const [dragging, setDragging] = useState(false)
  const margin = { top: 24, right: 12, bottom: 34, left: 40 }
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
