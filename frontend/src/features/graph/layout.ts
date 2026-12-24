// Where each node goes: a force-directed layout (d3-force), computed once per view and
// drawn still. Pure, tested in layout.test.ts.
//
// d3-force treats edges as springs and nodes as charges that repel; running the
// simulation settles them where linked nodes sit close and the rest spread out. It's
// deterministic: d3's start positions (a phyllotaxis spiral) and its random source are
// fixed, so the same graph always gets the same picture. When the view changes, nodes
// keep their previous positions as the start, and new nodes start beside a placed
// neighbour, so the picture moves as little as it can.

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import type { SimulationLinkDatum, SimulationNodeDatum } from 'd3-force'
import type { EdgeKind, NodeKind } from './types.ts'

export type Point = { x: number; y: number }
type LayoutNode = { id: string; kind: NodeKind; papers: number }
type LayoutEdge = { source: string; target: string; kind: EdgeKind }
type SimNode = SimulationNodeDatum & { id: string; kind: NodeKind; r: number }

const MAX_TICKS = 300
const LINK_DISTANCE: Record<EdgeKind, number> = { wrote: 34, uses: 70, compares: 80, dataset: 70, metric: 70, topic: 90, concept: 70, cites: 130 }

/** A node's drawn radius: papers largest; shared nodes grow a little with their papers. */
export function nodeRadius(node: { kind: NodeKind; papers: number }): number {
  if (node.kind === 'paper') return 9
  const base = node.kind === 'author' ? 3.5 : node.kind === 'topic' ? 7 : 5
  return base + Math.min(4, Math.max(0, node.papers - 1))
}

export function layoutGraph(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[], previous?: ReadonlyMap<string, Point>): Map<string, Point> {
  const sim: SimNode[] = nodes.map((node) => {
    const at = previous?.get(node.id)
    return { id: node.id, kind: node.kind, r: nodeRadius(node), ...(at && { x: at.x, y: at.y }) }
  })
  const byId = new Map(sim.map((node) => [node.id, node]))
  // New nodes start beside a neighbour that has a place, on a spiral so they don't stack.
  let placedNew = 0
  for (const edge of edges) {
    for (const [mine, theirs] of [
      [edge.source, edge.target],
      [edge.target, edge.source],
    ]) {
      const node = byId.get(mine)
      const anchor = byId.get(theirs)
      if (node && anchor && node.x === undefined && anchor.x !== undefined && anchor.y !== undefined) {
        const angle = placedNew * 2.399963 // the golden angle
        node.x = anchor.x + 24 * Math.cos(angle)
        node.y = anchor.y + 24 * Math.sin(angle)
        placedNew++
      }
    }
  }

  const links: (SimulationLinkDatum<SimNode> & { kind: EdgeKind })[] = edges.map((edge) => ({ source: edge.source, target: edge.target, kind: edge.kind }))
  const simulation = forceSimulation(sim)
    .force(
      'link',
      forceLink<SimNode, (typeof links)[number]>(links)
        .id((node) => node.id)
        .distance((link) => LINK_DISTANCE[link.kind]),
    )
    .force('charge', forceManyBody<SimNode>().strength((node) => (node.kind === 'paper' ? -320 : node.kind === 'author' ? -40 : -110)))
    .force('collide', forceCollide<SimNode>((node) => node.r + (node.kind === 'paper' ? 14 : 4)))
    // A gentle pull to the middle keeps unlinked papers and separate clusters on screen.
    .force('x', forceX(0).strength(0.05))
    .force('y', forceY(0).strength(0.05))
    .stop()
  // Mostly placed already: a smaller nudge, so the picture doesn't reshuffle.
  const reused = previous ? sim.filter((node) => previous.has(node.id)).length : 0
  if (reused > sim.length / 2) simulation.alpha(0.3)
  for (let tick = 0; tick < MAX_TICKS && simulation.alpha() > simulation.alphaMin(); tick++) simulation.tick()

  return new Map(sim.map((node) => [node.id, { x: node.x ?? 0, y: node.y ?? 0 }]))
}

/** The box around all points, padded by each node's radius. */
export function bounds(points: Iterable<Point>, pad = 40): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of points) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  if (x0 === Infinity) return { x0: -pad, y0: -pad, x1: pad, y1: pad }
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad }
}
