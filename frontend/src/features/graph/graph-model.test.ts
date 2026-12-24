import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { EdgeKind, GraphEdge, GraphNode, NodeKind } from './types.ts'
import { adjacency, countKinds, DEFAULT_KINDS, defaultView, neighbourhood, searchNodes, SHARED_ONLY_ABOVE, visibleGraph } from './graph-model.ts'
import { bounds, layoutGraph, nodeRadius } from './layout.ts'

function n(id: string, kind: NodeKind, papers = 1, label = id): GraphNode {
  return { id, kind, label, paper_id: kind === 'paper' ? id : null, names: [label], papers }
}
function e(kind: EdgeKind, source: string, target: string): GraphEdge {
  return { id: `${kind}:${source}>${target}`, kind, source, target, evidence: [] }
}

// Two papers sharing a method and a topic; each with its own author, metric and concept.
const graph = {
  nodes: [
    n('p1', 'paper', 1), n('p2', 'paper', 1), n('p3', 'paper', 0),
    n('m:transformer', 'method', 2), n('t:nlp', 'topic', 2),
    n('a:ada', 'author', 1), n('a:alan', 'author', 1), n('x:bleu', 'metric', 1), n('c:attention', 'concept', 1),
  ],
  edges: [
    e('uses', 'p1', 'm:transformer'), e('uses', 'p2', 'm:transformer'), e('topic', 'p1', 't:nlp'), e('topic', 'p2', 't:nlp'),
    e('wrote', 'a:ada', 'p1'), e('wrote', 'a:alan', 'p2'), e('metric', 'p1', 'x:bleu'), e('concept', 'p2', 'c:attention'), e('cites', 'p2', 'p1'),
  ],
}
const adj = adjacency(graph)
const ids = (nodes: GraphNode[]) => nodes.map((node) => node.id).sort()

test('the default view hides metrics, and shows every paper even unlinked', () => {
  const view = visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: false, focus: null }, adj)
  assert.deepEqual(ids(view.nodes), ['a:ada', 'a:alan', 'c:attention', 'm:transformer', 'p1', 'p2', 'p3', 't:nlp'])
  assert.deepEqual(view.hidden, { kinds: 1, single: 0, capped: 0, unlinked: 0 })
  assert.ok(view.edges.every((edge) => edge.kind !== 'metric'))
})

test('shared only keeps nodes linked to two papers or more', () => {
  const view = visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: true, focus: null }, adj)
  assert.deepEqual(ids(view.nodes), ['m:transformer', 'p1', 'p2', 'p3', 't:nlp'])
  assert.equal(view.hidden.single, 3)
  assert.deepEqual(view.edges.map((edge) => edge.kind).sort(), ['cites', 'topic', 'topic', 'uses', 'uses'])
})

test('shared only starts on only for big graphs', () => {
  assert.equal(defaultView(graph).sharedOnly, false)
  assert.equal(defaultView({ nodes: Array.from({ length: SHARED_ONLY_ABOVE + 1 }, (_, i) => n(`a${i}`, 'author')) }).sharedOnly, true)
})

test('papers can’t be filtered out', () => {
  const view = visibleGraph(graph, { kinds: new Set<NodeKind>(), sharedOnly: false, focus: null }, adj)
  assert.deepEqual(ids(view.nodes), ['p1', 'p2', 'p3'])
  assert.deepEqual(view.edges.map((edge) => edge.kind), ['cites'])
})

test('focus shows a paper, all its links, and the papers linked through them', () => {
  assert.deepEqual([...neighbourhood(graph, adj, 'p2')].sort(), ['a:alan', 'c:attention', 'm:transformer', 'p1', 'p2', 't:nlp'])
  // Its own single-paper nodes stay, even with shared only; p1's (Ada) don't.
  const view = visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: true, focus: 'p2' }, adj)
  assert.deepEqual(ids(view.nodes), ['a:alan', 'c:attention', 'm:transformer', 'p1', 'p2', 't:nlp'])
  // A focused method: the method and its papers.
  assert.deepEqual([...neighbourhood(graph, adj, 'm:transformer')].sort(), ['m:transformer', 'p1', 'p2'])
  // An unknown focus is ignored.
  assert.equal(visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: false, focus: 'gone' }, adj).nodes.length, 8)
})

test('the cap keeps papers and the most connected, and drops what it leaves unlinked', () => {
  const view = visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: false, focus: null }, adj, 4)
  assert.deepEqual(ids(view.nodes), ['m:transformer', 'p1', 'p2', 'p3'])
  assert.deepEqual(view.hidden, { kinds: 1, single: 0, capped: 4, unlinked: 0 })
  assert.ok(view.edges.every((edge) => view.nodes.some((node) => node.id === edge.source) && view.nodes.some((node) => node.id === edge.target)))
})

test('a node whose papers are all hidden is not drawn alone', () => {
  // With the cap at the three papers, every other node loses its links.
  const view = visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: false, focus: null }, adj, 3)
  assert.deepEqual(ids(view.nodes), ['p1', 'p2', 'p3'])
  const many = { nodes: [n('p1', 'paper', 0), n('a', 'author', 1)], edges: [] }
  assert.deepEqual(visibleGraph(many, { kinds: DEFAULT_KINDS, sharedOnly: false, focus: null }, adjacency(many)).hidden.unlinked, 1)
})

test('counts and search', () => {
  assert.deepEqual(countKinds(graph.nodes), { paper: 3, topic: 1, concept: 1, method: 1, dataset: 0, metric: 1, author: 2 })
  const nodes = [n('1', 'method', 1, 'Multi-head attention'), n('2', 'concept', 3, 'attention mechanism'), n('3', 'paper', 1, 'Attention Is All You Need')]
  assert.deepEqual(searchNodes(nodes, 'attention').map((node) => node.id), ['2', '3', '1'])
  assert.deepEqual(searchNodes(nodes, 'head ATTENTION').map((node) => node.id), ['1'])
  assert.deepEqual(searchNodes(nodes, '  '), [])
})

test('layout: deterministic, finite, linked nodes closer than unlinked ones', () => {
  const view = visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: false, focus: null }, adj)
  const first = layoutGraph(view.nodes, view.edges)
  const second = layoutGraph(view.nodes, view.edges)
  assert.deepEqual(first, second)
  for (const p of first.values()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y))
  const distance = (a: string, b: string) => Math.hypot(first.get(a)!.x - first.get(b)!.x, first.get(a)!.y - first.get(b)!.y)
  assert.ok(distance('a:ada', 'p1') < distance('a:ada', 'p2'))
  assert.ok(distance('p1', 'p3') < 1000) // p3 is linked to nothing, but the centre pull keeps it on screen
})

test('layout: a changed view keeps nodes near where they were', () => {
  const all = visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: false, focus: null }, adj)
  const before = layoutGraph(all.nodes, all.edges)
  const fewer = visibleGraph(graph, { kinds: DEFAULT_KINDS, sharedOnly: true, focus: null }, adj)
  const after = layoutGraph(fewer.nodes, fewer.edges, before)
  for (const node of fewer.nodes) {
    const moved = Math.hypot(after.get(node.id)!.x - before.get(node.id)!.x, after.get(node.id)!.y - before.get(node.id)!.y)
    assert.ok(moved < 80, `${node.id} moved ${moved.toFixed(0)}`)
  }
})

test('radius and bounds', () => {
  assert.ok(nodeRadius({ kind: 'paper', papers: 0 }) > nodeRadius({ kind: 'method', papers: 1 }))
  assert.ok(nodeRadius({ kind: 'method', papers: 5 }) > nodeRadius({ kind: 'method', papers: 1 }))
  assert.equal(nodeRadius({ kind: 'method', papers: 50 }), nodeRadius({ kind: 'method', papers: 5 })) // capped growth
  assert.deepEqual(bounds([{ x: 0, y: 10 }, { x: 20, y: -5 }], 5), { x0: -5, y0: -10, x1: 25, y1: 15 })
  assert.deepEqual(bounds([], 5), { x0: -5, y0: -5, x1: 5, y1: 5 })
})
