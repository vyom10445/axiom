import type { ReactNode } from 'react'
import type { VizId } from '@/app/visualization-concepts'
import { diverging, sequential } from '@/components/viz/color'
import { DEFAULT_WEIGHTS, forward } from './viz/forward-pass/math'
import { descend, SURFACES } from './viz/gradient-descent/math'
import { chunkText, retrieve, SAMPLE_QUESTIONS, SAMPLE_TEXT, tfidf, vectorizeQuery } from './viz/rag-pipeline/math'
import { attend, embed, HEADS, SENTENCES, tokenize } from './viz/self-attention/math'
import { positionalMatrix } from './viz/transformer/math'

/*
 * A small picture of each visualization for the index, drawn from the same math with the
 * settings it opens with (the Transformer's shows its sinusoidal positions, which are an
 * option there). Not a screenshot, so it can't go out of date, and it follows the theme.
 */
const W = 320
const H = 140

/** The stretched bowl: its contours are ellipses, x² + k·y² = 2L. */
function Descent() {
  const [k, unit] = [10, W / 10]
  const at = (x: number, y: number) => [W / 2 + x * unit, H / 2 - y * unit] as const
  const { steps } = descend(SURFACES.bowl, [-4, 2], 0.15, 0, k)
  const levels = Array.from({ length: 11 }, (_, i) => 40 * 0.6 ** i)
  const points = steps.map((s) => at(s.x, s.y))
  return (
    <>
      <rect width={W} height={H} style={{ fill: sequential(1) }} />
      {levels.map((loss, i) => (
        <ellipse key={loss} cx={W / 2} cy={H / 2} rx={Math.sqrt(2 * loss) * unit} ry={Math.sqrt((2 * loss) / k) * unit} style={{ fill: sequential(1 - (i + 1) / levels.length) }} />
      ))}
      <polyline points={points.map((p) => p.join()).join(' ')} fill="none" stroke="var(--data-2)" strokeWidth={2} strokeLinejoin="round" />
      {points.slice(0, 14).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3} fill="var(--data-2)" />
      ))}
    </>
  )
}

function Network() {
  const pass = forward(DEFAULT_WEIGHTS, [1, -0.5], 'relu')
  const rows = (n: number) => Array.from({ length: n }, (_, i) => (H * (i + 1)) / (n + 1))
  const [xs, ys] = [[50, W / 2, W - 50], [rows(2), rows(3), rows(2)]]
  const edges = [DEFAULT_WEIGHTS.W1, DEFAULT_WEIGHTS.W2].flatMap((matrix, layer) => matrix.flatMap((row, to) => row.map((w, from) => ({ layer, to, from, w }))))
  const fills = [pass.x.map((v) => diverging(v / 2)), pass.a1.map((v) => diverging(v / 2)), pass.p.map(sequential)]
  return (
    <>
      {edges.map(({ layer, to, from, w }) => (
        <line key={`${layer}${to}${from}`} x1={xs[layer]} y1={ys[layer][from]} x2={xs[layer + 1]} y2={ys[layer + 1][to]} strokeWidth={0.5 + 2.5 * Math.abs(w)} style={{ stroke: diverging(Math.sign(w)) }} />
      ))}
      {fills.flatMap((layer, l) => layer.map((fill, i) => <circle key={`${l}${i}`} cx={xs[l]} cy={ys[l][i]} r={14} className="stroke-input" strokeWidth={1.25} style={{ fill }} />))}
    </>
  )
}

function Attention() {
  const words = tokenize(SENTENCES.cat)
  const query = words.indexOf('it')
  const weights = attend(embed(words), HEADS.reference, { scaled: true, causal: false, sharpness: 1 }).weights[query]
  const most = Math.max(...weights)
  // Words get room by their length: 43 characters with the spaces.
  const letter = (W - 16) / words.join(' ').length
  const x = words.map((word, i) => 8 + letter * (words.slice(0, i).join(' ').length + (i ? 1 : 0) + word.length / 2))
  return words.map((word, i) => (
    <g key={i}>
      {i !== query && (
        <path d={`M${x[query]},108 Q${(x[query] + x[i]) / 2},${108 - Math.abs(x[query] - x[i])} ${x[i]},108`} fill="none" stroke="var(--data-1)" strokeWidth={1 + 9 * weights[i]} strokeOpacity={0.25 + (0.75 * weights[i]) / most} strokeLinecap="round" />
      )}
      <text x={x[i]} y={127} textAnchor="middle" fontSize={12} className={i === query || weights[i] === most ? 'fill-foreground' : 'fill-subtle-foreground'}>
        {word}
      </text>
    </g>
  ))
}

function Positions() {
  const [positions, dims] = [40, 14]
  return positionalMatrix(positions, dims, dims).flatMap((row, pos) =>
    row.map((v, dim) => <rect key={`${pos}-${dim}`} x={(pos * W) / positions} y={(dim * H) / dims} width={W / positions - 0.75} height={H / dims - 0.75} style={{ fill: diverging(v) }} />),
  )
}

function Retrieval() {
  const vectors = tfidf(chunkText(SAMPLE_TEXT, 50, 10).map((c) => c.text))
  const hits = retrieve(vectorizeQuery(SAMPLE_QUESTIONS[0], vectors).vector, vectors, 3, 0.05).toSorted((a, b) => a.chunk - b.chunk)
  const best = Math.max(...hits.map((h) => h.score))
  const step = (W - 32) / hits.length
  return hits.map((hit, i) => {
    const height = 3 + (92 * hit.score) / best
    return (
      <g key={hit.chunk}>
        <rect x={16 + i * step + 4} y={112 - height} width={step - 8} height={height} rx={2} fill={hit.retrieved ? 'var(--data-1)' : 'var(--seq-lo)'} />
        <text x={16 + (i + 0.5) * step} y={130} textAnchor="middle" fontSize={12} className={hit.retrieved ? 'fill-foreground' : 'fill-subtle-foreground'}>
          {hit.chunk + 1}
        </text>
      </g>
    )
  })
}

const PREVIEWS: Record<VizId, { draw: () => ReactNode; caption: string }> = {
  'gradient-descent': { draw: Descent, caption: 'Each dot is one step toward the lowest point.' },
  'forward-pass': { draw: Network, caption: 'Thicker lines are stronger weights.' },
  'self-attention': { draw: Attention, caption: 'What “it” pays attention to.' },
  transformer: { draw: Positions, caption: 'How a Transformer can mark each word’s position.' },
  'rag-pipeline': { draw: Retrieval, caption: 'How well each chunk matches a question. The best three are used.' },
}

/** Decoration beside the entry's own words, so it's hidden from assistive technology. */
export function VizPreview({ id }: { id: VizId }) {
  const { draw: Draw, caption } = PREVIEWS[id]
  return (
    <span aria-hidden="true" className="grid gap-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full rounded-sm bg-field">
        <Draw />
      </svg>
      <span className="type-meta text-subtle-foreground">{caption}</span>
    </span>
  )
}
