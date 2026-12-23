import { scaleLinear, scaleLog } from 'd3-scale'
import { useState } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import { AxisBottom, AxisLeft } from './Axis'
import { ChartTooltip } from './ChartTooltip'
import { NumbersTable } from './NumbersTable'

export type LineSeries = { id: string; label: string; color: string; points: { x: number; y: number }[] }

type LineChartProps = {
  /** What the chart shows, for screen readers and the table's caption. */
  title: string
  series: LineSeries[]
  xLabel: string
  yLabel: string
  yScale?: 'linear' | 'log'
  height?: number
  formatX?: (v: number) => string
  formatY?: (v: number) => string
  /** A vertical rule at this x (e.g. the current step). */
  marker?: number
}

const MARGIN = { top: 22, right: 16, bottom: 36, left: 52 }

/**
 * Lines over a shared x axis, drawn at the container's real width. One y axis only (never
 * two scales). Hovering shows a crosshair at the nearest x with every series' value; a
 * legend appears for two or more series, and the numbers are always available as a table.
 */
// Log axes span decades: 1e-6 reads better than 0.00000100.
const formatLog = (v: number) => (v >= 0.01 && v < 1e4 ? String(Number(v.toPrecision(3))) : v.toExponential(0))

export function LineChart({ title, series, xLabel, yLabel, yScale = 'linear', height = 200, formatX = String, formatY = yScale === 'log' ? formatLog : (v) => v.toPrecision(3), marker }: LineChartProps) {
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const all = series.flatMap((s) => s.points)
  const xs = all.map((p) => p.x)
  const ys = all.map((p) => p.y).filter((y) => (yScale === 'log' ? y > 0 : Number.isFinite(y)))
  const innerW = Math.max(0, width - MARGIN.left - MARGIN.right)
  const innerH = height - MARGIN.top - MARGIN.bottom
  const x = scaleLinear()
    .domain([Math.min(...xs, 0), Math.max(...xs, 1)])
    .range([MARGIN.left, MARGIN.left + innerW])
  const [yMin, yMax] = ys.length ? [Math.min(...ys), Math.max(...ys)] : [1, 10]
  const y =
    yScale === 'log'
      ? scaleLog()
          .domain([yMin === yMax ? yMin / 10 : yMin, yMin === yMax ? yMax * 10 : yMax])
          .range([MARGIN.top + innerH, MARGIN.top])
          .nice()
      : scaleLinear()
          .domain([Math.min(0, yMin), yMax === yMin ? yMax + 1 : yMax])
          .range([MARGIN.top + innerH, MARGIN.top])
          .nice()
  const path = (s: LineSeries) =>
    s.points
      .filter((p) => (yScale === 'log' ? p.y > 0 : Number.isFinite(p.y)))
      .map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`)
      .join('')
  const xValues = [...new Set(xs)].sort((a, b) => a - b)

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const value = x.invert(event.clientX - box.left + MARGIN.left)
    let best = xValues[0]
    for (const v of xValues) if (Math.abs(v - value) < Math.abs(best - value)) best = v
    setHover(best ?? null)
  }

  return (
    <figure className="m-0 grid gap-2">
      {series.length > 1 && (
        <figcaption className="flex flex-wrap gap-x-4 gap-y-1 type-meta text-muted-foreground">
          {series.map((s) => (
            <span key={s.id} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </figcaption>
      )}
      <div ref={ref} className="relative">
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={title} className="block overflow-visible">
            <AxisLeft scale={y} x={MARGIN.left} ticks={4} format={formatY} label={yLabel} grid={innerW} />
            <AxisBottom scale={x} y={MARGIN.top + innerH} ticks={Math.max(2, Math.floor(innerW / 70))} format={formatX} label={xLabel} />
            {marker !== undefined && <line x1={x(marker)} x2={x(marker)} y1={MARGIN.top} y2={MARGIN.top + innerH} className="stroke-muted-foreground" strokeDasharray="3 3" />}
            {series.map((s) => (
              <path key={s.id} d={path(s)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {hover !== null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={MARGIN.top} y2={MARGIN.top + innerH} className="stroke-muted-foreground" />
                {series.map((s) => {
                  const p = s.points.find((q) => q.x === hover)
                  if (!p || (yScale === 'log' && p.y <= 0)) return null
                  return <circle key={s.id} cx={x(p.x)} cy={y(p.y)} r={4} fill={s.color} className="stroke-sheet" strokeWidth={2} />
                })}
              </g>
            )}
            {/* The hit area covers the whole plot, larger than any mark. */}
            <rect x={MARGIN.left} y={MARGIN.top} width={innerW} height={innerH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        {hover !== null && width > 0 && (
          <ChartTooltip x={x(hover)} y={MARGIN.top} width={width}>
            <span className="text-muted-foreground">
              {xLabel} {formatX(hover)}
            </span>
            {series.map((s) => {
              const p = s.points.find((q) => q.x === hover)
              return p ? (
                <span key={s.id} className="flex items-center gap-1.5">
                  {series.length > 1 && <span aria-hidden="true" className="size-2 rounded-full" style={{ background: s.color }} />}
                  {series.length > 1 ? `${s.label}: ` : `${yLabel}: `}
                  {formatY(p.y)}
                </span>
              ) : null
            })}
          </ChartTooltip>
        )}
      </div>
      <NumbersTable
        caption={title}
        columns={[xLabel, ...series.map((s) => s.label)]}
        rows={xValues.map((v) => [formatX(v), ...series.map((s) => { const p = s.points.find((q) => q.x === v); return p ? formatY(p.y) : '' })])}
      />
    </figure>
  )
}
