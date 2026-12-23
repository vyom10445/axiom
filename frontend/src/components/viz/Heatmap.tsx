import { useState } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import { ChartTooltip } from './ChartTooltip'
import { NumbersTable } from './NumbersTable'

type HeatmapProps = {
  title: string
  rows: string[]
  columns: string[]
  /** values[row][column] */
  values: number[][]
  /** A CSS color for a value (from components/viz/color.ts). */
  color: (value: number) => string
  format?: (value: number) => string
  rowLabel: string
  columnLabel: string
  /** Print each value in its cell (small matrices). */
  showValues?: boolean
  /** Draw this row's outline (the selected query, for instance). */
  selectedRow?: number
  onRowSelect?: (row: number) => void
  /** Cells with this value are drawn hatched-empty (masked entries, say). */
  isEmpty?: (row: number, column: number) => boolean
  maxCell?: number
  /** Show every nth column label (large matrices). */
  columnLabelEvery?: number
  rowLabelEvery?: number
}

/**
 * A matrix as colored cells with labelled rows and columns, sized to its container. Hover
 * names the cell and its value; values can be printed in the cells; the numbers are also a
 * table. Cells are separated by a 2px surface gap when they're large enough to need it.
 */
export function Heatmap({
  title,
  rows,
  columns,
  values,
  color,
  format = (v) => v.toFixed(2),
  rowLabel,
  columnLabel,
  showValues = false,
  selectedRow,
  onRowSelect,
  isEmpty,
  maxCell = 48,
  columnLabelEvery = 1,
  rowLabelEvery = 1,
}: HeatmapProps) {
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  const [hover, setHover] = useState<[number, number] | null>(null)
  const labelW = Math.min(96, Math.max(28, ...rows.map((r) => r.length * 7 + 8)))
  const headH = columnLabelEvery === 1 && columns.some((c) => c.length > 3) ? 56 : 20
  // Labels set at −45° reach past the last column: keep room for them on the right.
  const padRight = headH > 20 ? 36 : 0
  const cell = Math.max(2, Math.min(maxCell, Math.floor((width - labelW - padRight) / Math.max(1, columns.length))))
  const gap = cell >= 14 ? 2 : 0
  const w = labelW + cell * columns.length + padRight
  const h = headH + cell * rows.length

  return (
    <figure className="m-0 grid gap-2">
      <div ref={ref} className="relative">
        {width > 0 && (
          <svg width={w} height={h} role="img" aria-label={title} className="block">
            {columns.map((c, j) =>
              j % columnLabelEvery === 0 ? (
                <text
                  key={j}
                  className={cn('type-meta', hover?.[1] === j ? 'fill-foreground' : 'fill-subtle-foreground')}
                  transform={headH > 20 ? `translate(${labelW + j * cell + cell / 2} ${headH - 6}) rotate(-45)` : `translate(${labelW + j * cell + cell / 2} ${headH - 6})`}
                  textAnchor={headH > 20 ? 'start' : 'middle'}
                >
                  {c}
                </text>
              ) : null,
            )}
            {rows.map((r, i) => (
              <g key={i}>
                {i % rowLabelEvery === 0 && (
                  <text
                    x={labelW - 6}
                    y={headH + i * cell + cell / 2}
                    dy="0.32em"
                    textAnchor="end"
                    className={cn('type-meta', selectedRow === i || hover?.[0] === i ? 'fill-foreground font-semibold' : 'fill-subtle-foreground', onRowSelect && 'cursor-pointer')}
                    onClick={onRowSelect ? () => onRowSelect(i) : undefined}
                  >
                    {r}
                  </text>
                )}
                {values[i].map((v, j) => {
                  const empty = isEmpty?.(i, j)
                  return (
                    <rect
                      key={j}
                      x={labelW + j * cell + gap / 2}
                      y={headH + i * cell + gap / 2}
                      width={cell - gap}
                      height={cell - gap}
                      rx={gap ? 2 : 0}
                      style={empty ? undefined : { fill: color(v) }}
                      className={cn(empty && 'fill-transparent stroke-border', onRowSelect && 'cursor-pointer')}
                      strokeDasharray={empty ? '2 2' : undefined}
                      onPointerEnter={() => setHover([i, j])}
                      onPointerLeave={() => setHover(null)}
                      onClick={onRowSelect ? () => onRowSelect(i) : undefined}
                    />
                  )
                })}
                {showValues &&
                  values[i].map((v, j) =>
                    isEmpty?.(i, j) ? null : (
                      <text key={`t${j}`} x={labelW + j * cell + cell / 2} y={headH + i * cell + cell / 2} dy="0.32em" textAnchor="middle" className="pointer-events-none fill-foreground type-meta" style={{ paintOrder: 'stroke', stroke: 'var(--raised)', strokeWidth: 3 }}>
                        {format(v)}
                      </text>
                    ),
                  )}
                {selectedRow === i && <rect x={labelW} y={headH + i * cell} width={cell * columns.length} height={cell} fill="none" className="pointer-events-none stroke-foreground" strokeWidth={1.5} rx={3} />}
              </g>
            ))}
          </svg>
        )}
        {hover && width > 0 && (
          <ChartTooltip x={Math.min(w, labelW + hover[1] * cell + cell)} y={headH + hover[0] * cell} width={width}>
            <span className="text-muted-foreground">
              {rowLabel} {rows[hover[0]]}, {columnLabel} {columns[hover[1]]}
            </span>
            <span>{isEmpty?.(hover[0], hover[1]) ? 'Masked' : format(values[hover[0]][hover[1]])}</span>
          </ChartTooltip>
        )}
      </div>
      <NumbersTable caption={title} columns={[`${rowLabel} \\ ${columnLabel}`, ...columns]} rows={rows.map((r, i) => [r, ...values[i].map((v, j) => (isEmpty?.(i, j) ? 'masked' : format(v)))])} />
    </figure>
  )
}
