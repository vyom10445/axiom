// Recessive axes for SVG charts: hairline baseline, short ticks, labels in the meta type.
// The scale (from d3-scale) supplies positions and tick values; React draws everything.

type TickScale = {
  (value: number): number
  ticks: (count?: number) => number[]
  range: () => number[]
}

export function AxisBottom({ scale, y, ticks = 5, format = String, label }: { scale: TickScale; y: number; ticks?: number; format?: (v: number) => string; label?: string }) {
  const [x0, x1] = scale.range()
  return (
    <g aria-hidden="true" transform={`translate(0 ${y})`}>
      <line x1={x0} x2={x1} className="stroke-input" strokeWidth={1} />
      {scale.ticks(ticks).map((t) => (
        <g key={t} transform={`translate(${scale(t)} 0)`}>
          <line y2={4} className="stroke-input" />
          <text y={16} textAnchor="middle" className="fill-subtle-foreground type-meta">
            {format(t)}
          </text>
        </g>
      ))}
      {label && (
        <text x={x1} y={32} textAnchor="end" className="fill-muted-foreground type-meta">
          {label}
        </text>
      )}
    </g>
  )
}

export function AxisLeft({ scale, x, ticks = 5, format = String, label, grid }: { scale: TickScale; x: number; ticks?: number; format?: (v: number) => string; label?: string; grid?: number }) {
  const [y0, y1] = scale.range()
  return (
    <g aria-hidden="true" transform={`translate(${x} 0)`}>
      {scale.ticks(ticks).map((t) => (
        <g key={t} transform={`translate(0 ${scale(t)})`}>
          {grid !== undefined && <line x2={grid} className="stroke-border" strokeWidth={1} />}
          <text x={-6} dy="0.32em" textAnchor="end" className="fill-subtle-foreground type-meta">
            {format(t)}
          </text>
        </g>
      ))}
      <line y1={y0} y2={y1} className="stroke-input" strokeWidth={1} />
      {label && (
        <text x={0} y={Math.min(y0, y1) - 10} textAnchor="start" className="fill-muted-foreground type-meta">
          {label}
        </text>
      )}
    </g>
  )
}
