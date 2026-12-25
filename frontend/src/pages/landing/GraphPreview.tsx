import { useMemo } from 'react'
import type { GraphEdge, GraphNode } from '@/features/graph/api'
import { GraphCanvas } from '@/features/graph/GraphCanvas'
import { layoutGraph } from '@/features/graph/layout'
import recorded from './recorded/graph.json'

const { nodes, edges } = recorded as unknown as { nodes: GraphNode[]; edges: GraphEdge[] }
const nothing = () => {}

/** Turned so that no paper's title runs into another's. */
const TURN = (75 * Math.PI) / 180
/** How much further apart the papers stand in the wide cell, each with its own nodes around it. */
const SPREAD = 0.6

/** The app's own layout, arranged for this cell. In the graph, places carry no meaning; links do. */
function arrange(spread: number) {
  const turned = [...layoutGraph(nodes, edges)].map(
    ([id, p]) => [id, { x: p.x * Math.cos(TURN) - p.y * Math.sin(TURN), y: p.x * Math.sin(TURN) + p.y * Math.cos(TURN) }] as const,
  )
  const papers = new Set(nodes.filter((node) => node.kind === 'paper').map((node) => node.id))
  const centres = turned.filter(([id]) => papers.has(id)).map(([, p]) => p)
  return new Map(
    turned.map(([id, p]) => {
      const nearest = centres.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a))
      return [id, { x: p.x + nearest.x * spread, y: p.y }]
    }),
  )
}

/** The Research Graph's own canvas on a recorded graph of four papers. A picture here: its cell is inert. */
export default function GraphPreview() {
  const positions = useMemo(() => arrange(window.matchMedia('(min-width: 48rem)').matches ? SPREAD : 0), [])
  return (
    <div className="h-full md:pl-[6%] [&_div:has(>button)]:hidden [&>div]:h-full">
      <GraphCanvas nodes={nodes} edges={edges} positions={positions} selected={null} onSelect={nothing} fitKey="landing" embedded />
    </div>
  )
}
