import { select } from 'd3-selection'
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom'
import { Maximize, Minus, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/tooltip'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import type { GraphEdge, GraphNode } from './api'
import { bounds, nodeRadius, type Point } from './layout'
import { NodeShape } from './NodeShape'

type GraphCanvasProps = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  positions: ReadonlyMap<string, Point>
  selected: string | null
  onSelect: (id: string | null) => void
  /** Zoom to fit the graph whenever this changes (a new scope or focus), not on every filter. */
  fitKey: string
  /** Inside a scrolling page: a plain wheel or one finger scrolls the page; Ctrl + wheel or a pinch zooms. */
  embedded?: boolean
}

const MIN_ZOOM = 0.15
const MAX_ZOOM = 4
const LABEL_ROOM = 220 // px, at most 30% of the stage: a paper label is at most ~36 characters

/**
 * The graph, drawn by React in screen coordinates. d3-zoom only reads the wheel, drag
 * and pinch gestures and reports a transform; nodes keep their size when zooming, so
 * zooming in spreads a dense cluster apart instead of magnifying it.
 *
 * Labels are culled: papers always, everything else when it's selected, hovered or
 * linked to the selection, or when zoomed in far enough to have room.
 */
export function GraphCanvas({ nodes, edges, positions, selected, onSelect, fitKey, embedded = false }: GraphCanvasProps) {
  const [sizeRef, size] = useElementSize<HTMLDivElement>()
  const svgRef = useRef<SVGSVGElement>(null)
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity)
  const [hovered, setHovered] = useState<string | null>(null)

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([MIN_ZOOM, MAX_ZOOM])
      .on('zoom', (event: { transform: ZoomTransform }) => setTransform(event.transform))
    if (embedded) {
      behavior.filter((event: WheelEvent | MouseEvent | TouchEvent) => {
        if (event.type === 'wheel') return event.ctrlKey
        if ('touches' in event) return event.touches.length > 1
        return !event.ctrlKey && !(event as MouseEvent).button
      })
    }
    zoomRef.current = behavior
    select(svg).call(behavior).on('dblclick.zoom', null)
    return () => {
      select(svg).on('.zoom', null)
    }
  }, [embedded])

  const fit = useCallback(() => {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior || size.width === 0 || positions.size === 0) return
    const box = bounds(positions.values(), 40)
    // Labels sit to the right of their nodes: keep room for one at the right edge.
    const width = size.width - Math.min(LABEL_ROOM, size.width * 0.3)
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(width / (box.x1 - box.x0), size.height / (box.y1 - box.y0), 1.6)))
    const x = width / 2 - k * ((box.x0 + box.x1) / 2)
    const y = size.height / 2 - k * ((box.y0 + box.y1) / 2)
    behavior.transform(select(svg), zoomIdentity.translate(x, y).scale(k))
  }, [positions, size.width, size.height])

  // Fit once the stage has a size, and again for each new scope or focus.
  const fitted = useRef<string | null>(null)
  useEffect(() => {
    const key = `${fitKey}|${size.width > 0}`
    if (size.width === 0 || fitted.current === key) return
    fitted.current = key
    fit()
  }, [fit, fitKey, size.width])

  function zoomBy(factor: number) {
    const svg = svgRef.current
    if (svg && zoomRef.current) zoomRef.current.scaleBy(select(svg), factor)
  }

  const neighbours = useMemo(() => {
    const near = new Map<string, Set<string>>()
    for (const edge of edges) {
      if (!near.has(edge.source)) near.set(edge.source, new Set())
      if (!near.has(edge.target)) near.set(edge.target, new Set())
      near.get(edge.source)!.add(edge.target)
      near.get(edge.target)!.add(edge.source)
    }
    return near
  }, [edges])

  const active = selected ?? hovered
  const near = active ? (neighbours.get(active) ?? new Set<string>()) : null
  const at = (id: string) => {
    const p = positions.get(id) ?? { x: 0, y: 0 }
    return { x: transform.applyX(p.x), y: transform.applyY(p.y) }
  }
  const maxLabel = size.width < 640 ? 22 : 36 // characters, before the selected node shows its whole name
  const showLabel = (node: GraphNode) =>
    node.kind === 'paper' || node.id === active || near?.has(node.id) || transform.k >= 2.2 || (transform.k >= 1.3 && node.papers >= 2)

  return (
    <div ref={sizeRef} className="relative h-[28rem] w-full overflow-hidden lg:h-full">
      <svg
        ref={svgRef}
        width={size.width}
        height={size.height}
        role="img"
        aria-label={`The graph: ${nodes.length} nodes, ${edges.length} links.${embedded ? '' : ' Choose a node in the panel to read about it.'}`}
        className={cn('block cursor-grab select-none active:cursor-grabbing', embedded ? 'touch-pan-y' : 'touch-none')}
        onClick={(event) => {
          if (event.target === event.currentTarget) onSelect(null)
        }}
      >
        <defs>
          <marker id="graph-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L8 4L0 8Z" className="fill-data-1" />
          </marker>
        </defs>
        <g>
          {edges.map((edge) => {
            const a = at(edge.source)
            const b = at(edge.target)
            const lit = active !== null && (edge.source === active || edge.target === active)
            const dim = active !== null && !lit
            const cites = edge.kind === 'cites'
            // Stop a citation's arrow at the cited paper's edge, not its centre.
            const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
            const cut = cites ? nodeRadius({ kind: 'paper', papers: 0 }) + 3 : 0
            const end = { x: b.x - ((b.x - a.x) / len) * cut, y: b.y - ((b.y - a.y) / len) * cut }
            return (
              <line
                key={edge.id}
                x1={a.x}
                y1={a.y}
                x2={end.x}
                y2={end.y}
                strokeWidth={cites ? 1.75 : lit ? 1.5 : 1}
                strokeDasharray={edge.kind === 'compares' ? '4 3' : undefined}
                markerEnd={cites ? 'url(#graph-arrow)' : undefined}
                className={cn(cites ? 'stroke-data-1' : lit ? 'stroke-foreground' : 'stroke-muted-foreground', dim ? 'opacity-15' : lit || cites ? 'opacity-90' : 'opacity-40')}
              />
            )
          })}
        </g>
        <g>
          {nodes.map((node) => {
            const p = at(node.id)
            const r = nodeRadius(node)
            const dim = active !== null && node.id !== active && !near?.has(node.id)
            return (
              <g
                key={node.id}
                data-node-id={node.id}
                className={cn('cursor-pointer', dim && 'opacity-25')}
                onClick={(event) => {
                  event.stopPropagation()
                  onSelect(node.id === selected ? null : node.id)
                }}
                onPointerEnter={() => setHovered(node.id)}
                onPointerLeave={() => setHovered((current) => (current === node.id ? null : current))}
              >
                {/* A hit area larger than the mark. */}
                <circle cx={p.x} cy={p.y} r={r + 7} className="fill-transparent" />
                <NodeShape kind={node.kind} x={p.x} y={p.y} r={r} emphasis={node.id === active} />
                {node.id === selected && <circle cx={p.x} cy={p.y} r={r + 5} className="fill-none stroke-primary" strokeWidth={2} />}
              </g>
            )
          })}
        </g>
        <g className="pointer-events-none">
          {nodes.filter(showLabel).map((node) => {
            const p = at(node.id)
            const full = node.id === active
            const text = !full && node.label.length > maxLabel ? `${node.label.slice(0, maxLabel - 2).trimEnd()}…` : node.label
            return (
              <text
                key={node.id}
                x={p.x + nodeRadius(node) + 5}
                y={p.y + 4}
                className={cn('type-meta', node.kind === 'paper' || full ? 'fill-foreground font-semibold' : 'fill-muted-foreground')}
                // A halo in the stage's colour keeps labels readable over edges.
                style={{ paintOrder: 'stroke', stroke: 'var(--well)', strokeWidth: 3.5, strokeLinejoin: 'round' }}
              >
                {text}
              </text>
            )
          })}
        </g>
      </svg>
      <div className="absolute bottom-3 left-3 flex gap-1 rounded-sm border border-border bg-card p-1 shadow-raised">
        <Tooltip label="Zoom in">
          <Button variant="ghost" size="icon-sm" aria-label="Zoom in" onClick={() => zoomBy(1.4)}>
            <Plus />
          </Button>
        </Tooltip>
        <Tooltip label="Zoom out">
          <Button variant="ghost" size="icon-sm" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.4)}>
            <Minus />
          </Button>
        </Tooltip>
        <Tooltip label="Fit the graph">
          <Button variant="ghost" size="icon-sm" aria-label="Fit the graph" onClick={fit}>
            <Maximize />
          </Button>
        </Tooltip>
      </div>
    </div>
  )
}
