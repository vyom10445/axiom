import type { NodeKind } from './api'

/**
 * A node's mark. Kind is told by shape first and colour second, so it never rests on
 * colour alone: papers are blue squares, models and techniques orange dots, datasets
 * green diamonds; topics, concepts, metrics and authors are neutral outlines and dots.
 * Drawn centred on (x, y) with radius r.
 */
export function NodeShape({ kind, x, y, r, emphasis = false }: { kind: NodeKind; x: number; y: number; r: number; emphasis?: boolean }) {
  const ring = emphasis ? 'stroke-foreground' : 'stroke-field'
  switch (kind) {
    case 'paper':
      return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} rx={2.5} className={`fill-data-1 ${ring}`} strokeWidth={2} />
    case 'method':
      return <circle cx={x} cy={y} r={r} className={`fill-data-2 ${ring}`} strokeWidth={2} />
    case 'dataset':
      return <path d={`M${x} ${y - r * 1.25}L${x + r * 1.25} ${y}L${x} ${y + r * 1.25}L${x - r * 1.25} ${y}Z`} className={`fill-data-3 ${ring}`} strokeWidth={2} />
    case 'topic':
      return <circle cx={x} cy={y} r={r} className={emphasis ? 'fill-card stroke-foreground' : 'fill-card stroke-muted-foreground'} strokeWidth={2.5} />
    case 'concept':
      return <circle cx={x} cy={y} r={r} className={emphasis ? 'fill-card stroke-foreground' : 'fill-card stroke-subtle-foreground'} strokeWidth={1.5} strokeDasharray="2.5 1.5" />
    case 'metric':
      return <rect x={x - r * 0.85} y={y - r * 0.85} width={r * 1.7} height={r * 1.7} className={emphasis ? 'fill-card stroke-foreground' : 'fill-card stroke-subtle-foreground'} strokeWidth={1.5} />
    case 'author':
      return <circle cx={x} cy={y} r={r} className={emphasis ? 'fill-foreground' : 'fill-muted-foreground'} />
  }
}

/** The mark at legend size, for filters, the legend and the inspector. */
export function KindGlyph({ kind, className }: { kind: NodeKind; className?: string }) {
  const r = kind === 'author' ? 3.5 : kind === 'dataset' ? 4.8 : 5.2
  return (
    <svg viewBox="0 0 16 16" width={16} height={16} aria-hidden className={className}>
      <NodeShape kind={kind} x={8} y={8} r={r} />
    </svg>
  )
}
