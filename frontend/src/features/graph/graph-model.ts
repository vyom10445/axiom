// What part of the graph is drawn: pure functions, tested in graph-model.test.ts.
//
// The server returns every node and edge it could support. Drawing all of them doesn't
// scale and hides the structure, so the view narrows it, and counts what it hides:
//   kinds       node types switched off in the filters
//   single      nodes linked to only one paper (optional): they connect nothing
//   capped      beyond MAX_RENDERED_NODES, the least connected
//   unlinked    nodes whose every link leads to a hidden node
// Papers are always shown: everything else is linked through them.
// Focusing a node shows it, everything linked to it, and the papers linked to those,
// whatever the other settings.

import type { GraphEdge, GraphNode, NodeKind, ResearchGraph } from './types.ts'

export const NODE_KINDS: readonly NodeKind[] = ['paper', 'topic', 'concept', 'method', 'dataset', 'metric', 'author']
/** The kinds the filters can switch off (papers always show). */
export const FILTER_KINDS: readonly NodeKind[] = NODE_KINDS.filter((kind) => kind !== 'paper')
/** Metrics (BLEU, accuracy) link most papers of a field: off until asked for. */
export const DEFAULT_KINDS: ReadonlySet<NodeKind> = new Set(['paper', 'topic', 'concept', 'method', 'dataset', 'author'])
export const MAX_RENDERED_NODES = 350
/** Above this many nodes, the view starts with nodes linked to one paper hidden. */
export const SHARED_ONLY_ABOVE = 150

export type GraphView = {
  kinds: ReadonlySet<NodeKind>
  sharedOnly: boolean
  focus: string | null
}

export type VisibleGraph = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  hidden: { kinds: number; single: number; capped: number; unlinked: number }
}

export type Adjacency = ReadonlyMap<string, ReadonlySet<string>>

export function adjacency(graph: Pick<ResearchGraph, 'nodes' | 'edges'>): Adjacency {
  const map = new Map<string, Set<string>>(graph.nodes.map((node) => [node.id, new Set()]))
  for (const edge of graph.edges) {
    map.get(edge.source)?.add(edge.target)
    map.get(edge.target)?.add(edge.source)
  }
  return map
}

export function defaultView(graph: Pick<ResearchGraph, 'nodes'>): GraphView {
  return { kinds: DEFAULT_KINDS, sharedOnly: graph.nodes.length > SHARED_ONLY_ABOVE, focus: null }
}

/** The nodes within reach of `focus`: itself, its neighbours, and the papers linked to those. */
export function neighbourhood(graph: Pick<ResearchGraph, 'nodes'>, adj: Adjacency, focus: string): Set<string> {
  const kind = new Map(graph.nodes.map((node) => [node.id, node.kind]))
  const near = new Set([focus])
  for (const neighbour of adj.get(focus) ?? []) {
    near.add(neighbour)
    if (kind.get(neighbour) === 'paper') continue
    for (const second of adj.get(neighbour) ?? []) if (kind.get(second) === 'paper') near.add(second)
  }
  return near
}

export function visibleGraph(graph: Pick<ResearchGraph, 'nodes' | 'edges'>, view: GraphView, adj: Adjacency, max = MAX_RENDERED_NODES): VisibleGraph {
  const hidden = { kinds: 0, single: 0, capped: 0, unlinked: 0 }
  const focus = view.focus && adj.has(view.focus) ? view.focus : null
  const near = focus ? neighbourhood(graph, adj, focus) : null
  const direct = focus ? (adj.get(focus) ?? new Set<string>()) : null

  let nodes = graph.nodes.filter((node) => {
    if (near && !near.has(node.id)) return false
    if (node.id === focus || node.kind === 'paper') return true
    if (!view.kinds.has(node.kind)) {
      hidden.kinds++
      return false
    }
    // Nodes linked to the focused node stay, even if only to it.
    if (view.sharedOnly && node.papers < 2 && !direct?.has(node.id)) {
      hidden.single++
      return false
    }
    return true
  })

  if (nodes.length > max) {
    const degree = (node: GraphNode) => adj.get(node.id)?.size ?? 0
    const ranked = [...nodes].sort(
      (a, b) =>
        Number(b.id === focus) - Number(a.id === focus) ||
        Number(b.kind === 'paper') - Number(a.kind === 'paper') ||
        b.papers - a.papers ||
        degree(b) - degree(a) ||
        a.id.localeCompare(b.id),
    )
    const kept = new Set(ranked.slice(0, max).map((node) => node.id))
    hidden.capped = nodes.length - kept.size
    nodes = nodes.filter((node) => kept.has(node.id))
  }

  let ids = new Set(nodes.map((node) => node.id))
  let edges = graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
  // A topic, method or author whose papers are all hidden is linked to nothing on screen.
  const linked = new Set(edges.flatMap((edge) => [edge.source, edge.target]))
  const orphans = nodes.filter((node) => node.kind !== 'paper' && node.id !== focus && !linked.has(node.id))
  if (orphans.length > 0) {
    hidden.unlinked = orphans.length
    ids = new Set(nodes.filter((node) => !orphans.includes(node)).map((node) => node.id))
    nodes = nodes.filter((node) => ids.has(node.id))
    edges = edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
  }
  return { nodes, edges, hidden }
}

/** Per kind, how many nodes the graph has (for the filters' counts). */
export function countKinds(nodes: readonly GraphNode[]): Record<NodeKind, number> {
  const counts = Object.fromEntries(NODE_KINDS.map((kind) => [kind, 0])) as Record<NodeKind, number>
  for (const node of nodes) counts[node.kind]++
  return counts
}

/** Nodes whose name contains every word of the query, best first: label starts, then shorter. */
export function searchNodes(nodes: readonly GraphNode[], query: string, limit = 8): GraphNode[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const matches = nodes.filter((node) => {
    const names = node.names.join(' ').toLocaleLowerCase() + ' ' + node.label.toLocaleLowerCase()
    return words.every((word) => names.includes(word))
  })
  const first = words[0]
  return matches
    .sort(
      (a, b) =>
        Number(b.label.toLocaleLowerCase().startsWith(first)) - Number(a.label.toLocaleLowerCase().startsWith(first)) ||
        b.papers - a.papers ||
        a.label.length - b.label.length,
    )
    .slice(0, limit)
}
