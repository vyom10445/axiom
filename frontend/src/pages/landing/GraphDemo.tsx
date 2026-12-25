import { useMemo, useState } from 'react'
import type { GraphEdge, GraphNode, NodeKind } from '@/features/graph/api'
import { GraphCanvas } from '@/features/graph/GraphCanvas'
import { layoutGraph } from '@/features/graph/layout'
import { KindGlyph } from '@/features/graph/NodeShape'
import recorded from './recorded/graph.json'

const { nodes, edges } = recorded as unknown as { nodes: GraphNode[]; edges: GraphEdge[] }

const LEGEND: { kind: NodeKind; label: string }[] = [
  { kind: 'paper', label: 'Paper' },
  { kind: 'method', label: 'Model or technique' },
  { kind: 'dataset', label: 'Dataset' },
  { kind: 'concept', label: 'Concept' },
  { kind: 'topic', label: 'Topic' },
  { kind: 'author', label: 'Author' },
]

/** The Research Graph's own canvas on a recorded graph of four papers. */
export default function GraphDemo() {
  const positions = useMemo(() => layoutGraph(nodes, edges), [])
  const [selected, setSelected] = useState<string | null>(null)
  return (
    <div className="overflow-hidden rounded-lg bg-muted shadow-sheet">
      <div className="lg:h-[34rem]">
        <GraphCanvas nodes={nodes} edges={edges} positions={positions} selected={selected} onSelect={setSelected} fitKey="landing" embedded />
      </div>
      <ul role="list" className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 border-t border-border p-4 type-meta text-muted-foreground">
        {LEGEND.map(({ kind, label }) => (
          <li key={kind} className="flex items-center gap-1.5">
            <KindGlyph kind={kind} />
            {label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-0.5 w-4 bg-data-1" />
          Cites
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="w-4 border-t border-dashed border-muted-foreground" />
          Compares against
        </li>
      </ul>
    </div>
  )
}
