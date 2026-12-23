import { useMemo, useState } from 'react'
import { sequential } from '@/components/viz/color'
import { Explanation, Readout } from '@/components/viz/controls'
import { Equation } from '@/components/viz/Equation'
import { Heatmap } from '@/components/viz/Heatmap'
import { NumbersTable } from '@/components/viz/NumbersTable'
import { texNumber } from '@/components/viz/tex'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import { ParamControls } from '../../ParamControls'
import { useOnReset, useViz } from '../../viz-context'
import { PanelSection, VizLayout } from '../../VizLayout'
import { attend, embed, FEATURES, HEADS, type HeadId, SENTENCES, tokenize, VALUE_DIMS } from './math'
import type { SPECS } from './spec'

const pct = (w: number) => `${(w * 100).toFixed(w < 0.1 ? 1 : 0)}%`
const f2 = (v: number) => (v === -Infinity ? '−∞' : v.toFixed(2))

export default function SelfAttention() {
  const { values } = useViz<typeof SPECS>()
  const tokens = useMemo(() => tokenize(SENTENCES[values.sentence]), [values.sentence])
  const X = useMemo(() => embed(tokens), [tokens])
  const head = HEADS[values.head as HeadId]
  const a = useMemo(() => attend(X, head, { scaled: values.scaled, causal: values.causal, sharpness: values.sharpness }), [X, head, values.scaled, values.causal, values.sharpness])
  const [query, setQuery] = useState(() => tokens.indexOf('it'))
  useOnReset(() => setQuery(tokenize(SENTENCES.cat).indexOf('it')))
  const i = Math.min(query, tokens.length - 1)
  const row = a.weights[i]
  const top = row.indexOf(Math.max(...row))
  const labels = tokens.map((t, j) => (tokens.indexOf(t) === j ? t : `${t}₂`))

  const stage = (
    <div className="grid gap-5 p-4 md:p-6">
      <div className="rounded-md bg-card p-4 shadow-raised">
        <h2 className="m-0 mb-1 type-subheading text-foreground">Where “{tokens[i]}” looks</h2>
        <p className="m-0 mb-2 type-meta text-subtle-foreground">Select a token to make it the query. Each arc’s width is the attention it pays to that token.</p>
        <TokenArcs tokens={tokens} weights={row} query={i} onSelect={setQuery} causal={values.causal} />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="rounded-md bg-card p-4 shadow-raised">
          <h2 className="m-0 mb-1 type-subheading text-foreground">Attention weights, every query by every key</h2>
          <p className="m-0 mb-3 type-meta text-subtle-foreground">Each row sums to 100%. Select a row to inspect that query.</p>
          <Heatmap
            title="Attention weights: rows are queries, columns are keys"
            rows={labels}
            columns={labels}
            values={a.weights}
            color={(w) => sequential(Math.sqrt(w))}
            format={pct}
            rowLabel="query"
            columnLabel="key"
            selectedRow={i}
            onRowSelect={setQuery}
            isEmpty={(r, c) => values.causal && c > r}
            maxCell={40}
          />
        </div>
        <div className="rounded-md bg-card p-4 shadow-raised">
          <h2 className="m-0 mb-3 type-subheading text-foreground">The arithmetic for “{tokens[i]}”</h2>
          <Arithmetic tokens={labels} a={a} i={i} scaled={values.scaled} />
        </div>
      </div>
    </div>
  )

  const vec = (v: number[]) => String.raw`\begin{pmatrix} ${v.map((x) => texNumber(x, 2)).join(' & ')} \end{pmatrix}`
  const panel = (
    <>
      <PanelSection title="Settings">
        <ParamControls />
        <p className="m-0 type-meta text-subtle-foreground">{head.looksFor}</p>
      </PanelSection>
      <PanelSection title={`Query “${tokens[i]}”`}>
        <Readout
          items={[
            { label: 'Most attention to', value: `${tokens[top]} (${pct(row[top])})` },
            { label: 'Query q', value: a.Q[i].map(f2).join(', ') },
            { label: 'Its own value v', value: a.V[i].map(f2).join(', ') },
            { label: 'Output z', value: a.output[i].map(f2).join(', ') },
          ]}
        />
        <p className="m-0 type-meta text-subtle-foreground">Value and output dimensions: {VALUE_DIMS.join(', ')}.</p>
      </PanelSection>
      <PanelSection title="The math">
        <Equation tex={String.raw`Z = \operatorname{softmax}\!\left(\frac{QK^{\top}}{\sqrt{d_k}} + M\right) V`} />
        <Equation tex={String.raw`q_i = s\,W_Q x_i, \quad k_j = W_K x_j, \quad v_j = W_V x_j`} />
        <Equation tex={String.raw`\alpha_{ij} = \frac{\exp(q_i \cdot k_j / \sqrt{d_k})}{\sum_{j'} \exp(q_i \cdot k_{j'} / \sqrt{d_k})}`} />
        <Equation tex={String.raw`z_i = \textstyle\sum_j \alpha_{ij}\, v_j, \qquad M_{ij} = \begin{cases} -\infty & j > i \text{ (masked)} \\ 0 & \text{otherwise} \end{cases}`} />
        <Equation tex={String.raw`z_{\text{${tokens[i]}}} = ${vec(a.output[i])}`} />
      </PanelSection>
      <Explanation title="Queries, keys and values">
        <p className="m-0">
          Every token is turned into three vectors by three learned matrices. Its <strong>query</strong> says what it is looking for, its <strong>key</strong> what it offers to be
          found by, and its <strong>value</strong> what it passes on. A token’s score for another is the dot product of its query with the other’s key; softmax turns a row of
          scores into weights that add up to 1, and the token’s output is the weighted sum of the values. That is how information moves between positions.
        </p>
      </Explanation>
      <Explanation title="Scaling and masking">
        <p className="m-0">
          Dot products grow with the vector length d_k, and large scores push softmax towards picking a single token, where its gradients vanish. Dividing by √d_k keeps them
          in range. The <strong>causal mask</strong> adds −∞ to the scores of later tokens, so their weight is exactly 0: a language model can’t look at words it hasn’t written yet.
        </p>
      </Explanation>
      <Explanation title="What this example simplifies">
        <p className="m-0">
          The token vectors here are five hand-set features ({FEATURES.join(', ')}), not a trained model’s embeddings, and each head’s weights were set by hand to look for one
          relation, so every number can be read. In one attention layer a token’s query comes from that token alone: telling “tired” from “strong” takes context that earlier
          layers mix in. There’s no position information here either, so without the mask the order of the other words makes no difference. Real models run many heads in
          parallel (multi-head attention) and add positions to the embeddings.
        </p>
      </Explanation>
    </>
  )

  return <VizLayout stage={stage} panel={panel} />
}

function TokenArcs({ tokens, weights, query, onSelect, causal }: { tokens: string[]; weights: number[]; query: number; onSelect: (i: number) => void; causal: boolean }) {
  const [ref, { width }] = useElementSize<HTMLDivElement>()
  const n = tokens.length
  const w = Math.max(width, n * 56)
  const xOf = (j: number) => ((j + 0.5) * w) / n
  const base = 110
  const max = Math.max(...weights)
  return (
    <div ref={ref} className="overflow-x-auto">
      <div style={{ width: w }}>
        <svg width={w} height={base + 4} aria-hidden="true" className="block">
          {weights.map((wt, j) => {
            if (wt === 0) return null
            const x1 = xOf(query)
            const x2 = xOf(j)
            const h = j === query ? 0 : Math.min(base - 14, 24 + Math.abs(x2 - x1) * 0.35)
            const d = j === query ? `M${x1 - 10},${base} C${x1 - 22},${base - 34} ${x1 + 22},${base - 34} ${x1 + 10},${base}` : `M${x1},${base} Q${(x1 + x2) / 2},${base - 2 * h} ${x2},${base}`
            return (
              <g key={j}>
                <path d={d} fill="none" stroke="var(--data-1)" strokeWidth={1 + 9 * wt} strokeOpacity={0.25 + 0.75 * (wt / max)} strokeLinecap="round" />
                {wt >= 0.08 && (
                  <text x={j === query ? x1 : (x1 + x2) / 2} y={j === query ? base - 30 : base - h - 4} textAnchor="middle" className="fill-foreground type-meta" style={{ paintOrder: 'stroke', stroke: 'var(--raised)', strokeWidth: 3 }}>
                    {pct(wt)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
        <div className="grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {tokens.map((t, j) => (
            <button
              key={j}
              type="button"
              aria-pressed={j === query}
              aria-label={`${t}${j === query ? ', the query' : `: ${pct(weights[j])} of the query’s attention`}`}
              onClick={() => onSelect(j)}
              className={cn(
                'mx-0.5 truncate rounded-sm border px-1 py-1.5 text-center type-body transition-colors',
                j === query ? 'border-foreground bg-foreground font-semibold text-background' : 'border-border bg-sheet text-foreground hover:bg-accent',
                causal && j > query && 'border-dashed text-subtle-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function Arithmetic({ tokens, a, i, scaled }: { tokens: string[]; a: ReturnType<typeof attend>; i: number; scaled: boolean }) {
  const rows = tokens.map((t, j) => ({ t, k: a.K[j], dot: a.dots[i][j], score: a.scores[i][j], w: a.weights[i][j] }))
  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse type-meta tabular-nums">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col" className="py-1 pr-2 font-semibold">key</th>
              <th scope="col" className="py-1 pr-2 font-semibold">k</th>
              <th scope="col" className="py-1 pr-2 text-right font-semibold">q·k</th>
              <th scope="col" className="py-1 pr-2 text-right font-semibold">{scaled ? `÷ √${a.dk}` : 'score'}</th>
              <th scope="col" className="py-1 text-right font-semibold">weight</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, j) => (
              <tr key={j} className={cn('border-t border-border', r.w === Math.max(...a.weights[i]) && 'font-semibold text-foreground')}>
                <td className="py-1 pr-2 text-foreground">{r.t}</td>
                <td className="py-1 pr-2 text-muted-foreground">({r.k.map(f2).join(', ')})</td>
                <td className="py-1 pr-2 text-right text-foreground">{f2(r.dot)}</td>
                <td className="py-1 pr-2 text-right text-foreground">{r.score === -Infinity ? 'masked' : f2(r.score)}</td>
                <td className="py-1 text-right text-foreground">
                  <span className="flex items-center justify-end gap-2">
                    <span aria-hidden="true" className="h-2 rounded-r-xs bg-data-1" style={{ width: `${r.w * 48}px` }} />
                    {pct(r.w)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <NumbersTable
        summary="Show every query, key and value"
        caption="Query, key and value vectors for every token"
        columns={['token', 'q', 'k', 'v', 'output z']}
        rows={tokens.map((t, j) => [t, a.Q[j].map(f2).join(', '), a.K[j].map(f2).join(', '), a.V[j].map(f2).join(', '), a.output[j].map(f2).join(', ')])}
      />
    </div>
  )
}
