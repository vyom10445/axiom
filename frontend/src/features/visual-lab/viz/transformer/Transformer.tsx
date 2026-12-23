import { ArrowDown, Plus } from 'lucide-react'
import { Link } from 'react-router'
import { diverging } from '@/components/viz/color'
import { Explanation, Readout } from '@/components/viz/controls'
import { Equation } from '@/components/viz/Equation'
import { Heatmap } from '@/components/viz/Heatmap'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ParamControls } from '../../ParamControls'
import { useViz } from '../../viz-context'
import { PanelSection, VizLayout } from '../../VizLayout'
import { type Config, countParameters, headsDivide, layerNorm, positionalMatrix, PRESETS, shortCount } from './math'
import { PARTS, type SPECS } from './spec'

type Part = (typeof PARTS)[number]['value']
const EXAMPLE = ['The', 'cat', 'sat', 'on', 'the', 'mat']
const n = EXAMPLE.length
const num = (v: number) => v.toLocaleString('en-US')

export default function Transformer() {
  const { values, set, setMany } = useViz<typeof SPECS>()
  const config: Config = { ...values, positional: values.positional as Config['positional'] }
  const part = values.part as Part
  const counts = countParameters(config)
  const d = config.dModel
  const dff = config.ffMult * d
  const valid = headsDivide(config)
  const dh = d / config.heads

  const box = (p: Part, label: string, shape: string, extra?: string) => (
    <button
      type="button"
      aria-pressed={part === p}
      onClick={() => set('part', p)}
      className={cn(
        'grid w-full gap-0.5 rounded-sm border px-3 py-2 text-left transition-colors',
        part === p ? 'border-foreground bg-card shadow-raised' : 'border-border bg-sheet hover:bg-card-hover',
        extra,
      )}
    >
      <span className="type-subheading text-foreground">{label}</span>
      <span className="type-meta text-subtle-foreground tabular-nums">{shape}</span>
    </button>
  )
  const arrow = (label?: string) => (
    <div className="flex items-center gap-2 py-1 pl-4 text-subtle-foreground">
      <ArrowDown className="size-3.5" aria-hidden="true" />
      {label && <span className="type-meta tabular-nums">{label}</span>}
    </div>
  )
  const add = () => (
    <button type="button" aria-pressed={part === 'residual'} onClick={() => set('part', 'residual')} className={cn('flex items-center gap-2 rounded-sm px-2 py-1 type-meta transition-colors', part === 'residual' ? 'bg-card text-foreground shadow-raised' : 'text-muted-foreground hover:bg-accent')}>
      <span className="grid size-5 place-items-center rounded-full border border-current">
        <Plus className="size-3" aria-hidden="true" />
      </span>
      add the block’s input back (residual)
    </button>
  )
  const stream = `${n} × ${num(d)}`

  const stage = (
    <div className="grid gap-5 p-4 md:p-6 xl:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)]">
      <div className="rounded-md bg-card p-4 shadow-raised">
        <h2 className="m-0 mb-3 type-subheading text-foreground">Decoder-only Transformer</h2>
        <div className="grid">
          {box('tokens', 'Tokens', `“${EXAMPLE.join(' ')}”: ${n} token ids`)}
          {arrow()}
          {box('embedding', 'Token embedding', `look up rows of ${num(config.vocab)} × ${num(d)}`)}
          {arrow()}
          {box('position', 'Add positional encoding', config.positional === 'learned' ? `learned ${num(config.context)} × ${num(d)}` : 'sinusoidal, no parameters')}
          {arrow(stream)}
          <div className="relative grid gap-0 rounded-md border border-dashed border-input p-2.5 pt-6">
            <span className="absolute top-1.5 right-2.5 type-meta font-semibold text-foreground tabular-nums">× {config.layers} blocks</span>
            {box('norm', 'Layer norm', stream)}
            {arrow()}
            {box('attention', `Masked multi-head attention`, `${config.heads} heads × ${valid ? dh : dh.toFixed(1)} dims`, !valid ? 'border-destructive' : undefined)}
            {add()}
            {arrow(stream)}
            {box('norm', 'Layer norm', stream)}
            {arrow()}
            {box('ffn', 'Feed-forward', `${num(d)} → ${num(dff)} → ${num(d)}`)}
            {add()}
          </div>
          {arrow(stream)}
          {box('norm', 'Final layer norm', stream)}
          {arrow()}
          {box('output', 'Output projection, softmax', `${n} × ${num(config.vocab)} probabilities`)}
        </div>
      </div>
      <div className="grid content-start gap-5">
        <div className="rounded-md bg-card p-4 shadow-raised">
          <Detail part={part} config={config} counts={counts} />
        </div>
        <div className="rounded-md bg-card p-4 shadow-raised">
          <h2 className="m-0 mb-3 type-subheading text-foreground">Where the {shortCount(counts.total)} parameters are</h2>
          <Breakdown counts={counts} />
        </div>
      </div>
    </div>
  )

  const panel = (
    <>
      <PanelSection title="Start from">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Button key={p.id} variant="secondary" size="sm" onClick={() => setMany(p.config)} title={p.note}>
              {p.name}
            </Button>
          ))}
        </div>
        <p className="m-0 type-meta text-subtle-foreground">{PRESETS.map((p) => `${p.name}: ${p.note}.`).join(' ')}</p>
      </PanelSection>
      <PanelSection title="Size">
        <ParamControls only={['dModel', 'heads', 'layers', 'ffMult', 'vocab', 'context', 'positional', 'tied']} />
        {!valid && (
          <p role="alert" className="m-0 type-body text-destructive">
            {num(d)} doesn’t divide by {config.heads} heads: each head would get {dh.toFixed(2)} dimensions. Pick a head count that divides d_model.
          </p>
        )}
        <Readout
          items={[
            { label: 'Parameters', value: num(counts.total) },
            { label: 'Per block', value: num(counts.attentionPerBlock + counts.ffnPerBlock + counts.normsPerBlock) },
            { label: 'Head size d_model / h', value: valid ? dh : '—', tone: valid ? 'default' : 'danger' },
          ]}
        />
      </PanelSection>
      <PanelSection title={PARTS.find((p) => p.value === part)!.label}>
        <PartExplanation part={part} config={config} />
      </PanelSection>
      <Explanation title="Reading the diagram">
        <p className="m-0">
          Data flows down. Between blocks every token is one vector of d_model numbers, so the stream is always n × d_model ({n} example tokens here). Select a part to see what it
          does, its shape and its formula. The parameter counts are exact for this arrangement (GPT-2’s), with biases and layer-norm gains included: the GPT-2 small preset gives
          its published 124,439,808.
        </p>
      </Explanation>
    </>
  )

  return <VizLayout stage={stage} panel={panel} />
}

function Breakdown({ counts }: { counts: ReturnType<typeof countParameters> }) {
  const groups = [
    { label: 'Embeddings and output', value: counts.tokenEmbedding + counts.positionEmbedding + counts.outputProjection, color: 'var(--data-1)' },
    { label: 'Attention', value: counts.attention, color: 'var(--data-2)' },
    { label: 'Feed-forward', value: counts.ffn, color: 'var(--data-3)' },
    { label: 'Layer norms', value: counts.norms, color: 'var(--rule-strong)' },
  ]
  return (
    <div className="grid gap-3">
      <div className="flex h-4 gap-0.5 overflow-hidden rounded-xs" role="img" aria-label={groups.map((g) => `${g.label} ${((g.value / counts.total) * 100).toFixed(1)}%`).join(', ')}>
        {groups.map((g) => g.value > 0 && <span key={g.label} className="h-full first:rounded-l-xs last:rounded-r-xs" style={{ width: `${(g.value / counts.total) * 100}%`, minWidth: 2, background: g.color }} />)}
      </div>
      <dl className="m-0 grid gap-1.5">
        {groups.map((g) => (
          <div key={g.label} className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-xs" style={{ background: g.color }} />
            <dt className="type-meta text-muted-foreground">{g.label}</dt>
            <dd className="m-0 ml-auto type-meta text-foreground tabular-nums">
              {num(g.value)} ({((g.value / counts.total) * 100).toFixed(1)}%)
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

const LN_EXAMPLE = [2.1, -0.4, 0.9, 3.2, -1.5, 0.3, 1.8, -0.6]

function Detail({ part, config, counts }: { part: Part; config: Config; counts: ReturnType<typeof countParameters> }) {
  const d = config.dModel
  if (part === 'position') {
    const dims = Math.min(d, 64)
    const positions = Math.min(config.context, 32)
    const pe = positionalMatrix(positions, dims, d)
    return (
      <div className="grid gap-2">
        <h2 className="m-0 type-subheading text-foreground">Sinusoidal positional encodings</h2>
        <p className="m-0 type-meta text-subtle-foreground">
          The first {positions} positions × the first {dims} of {d} dimensions, from −1 to 1. Early dimensions change fast with position, later ones slowly.
          {config.positional === 'learned' && ' This model learns its own position vectors instead: these are the 2017 scheme, for comparison.'}
        </p>
        <Heatmap
          title="Sinusoidal positional encoding: rows are positions, columns are dimensions"
          rows={pe.map((_, i) => String(i))}
          columns={Array.from({ length: dims }, (_, i) => String(i))}
          values={pe}
          color={(v) => diverging(v)}
          rowLabel="position"
          columnLabel="dimension"
          maxCell={14}
          columnLabelEvery={8}
          rowLabelEvery={4}
        />
      </div>
    )
  }
  if (part === 'norm') {
    const { mean, variance, y } = layerNorm(LN_EXAMPLE)
    return (
      <div className="grid gap-3">
        <h2 className="m-0 type-subheading text-foreground">Layer norm on an example vector (8 of d dimensions)</h2>
        <VectorRow label="before" values={LN_EXAMPLE} />
        <VectorRow label="after" values={y} />
        <p className="m-0 type-meta text-subtle-foreground tabular-nums">
          Mean {mean.toFixed(3)} and variance {variance.toFixed(3)} before; 0 and 1 after. Each token is normalized on its own; a learned gain γ and bias β (2d parameters
          per norm) then rescale it.
        </p>
      </div>
    )
  }
  if (part === 'attention') {
    const valid = headsDivide(config)
    const shown = Math.min(config.heads, 16)
    return (
      <div className="grid gap-3">
        <h2 className="m-0 type-subheading text-foreground">{config.heads} heads, each attending on its own</h2>
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(shown, 8)}, minmax(0, 1fr))` }}>
          {Array.from({ length: shown }, (_, h) => (
            <div key={h} className="grid aspect-square place-items-center rounded-xs bg-muted type-meta text-muted-foreground tabular-nums">
              {valid ? d / config.heads : '?'}
            </div>
          ))}
        </div>
        <p className="m-0 type-meta text-subtle-foreground">
          {config.heads > shown ? `The first ${shown} of ${config.heads} heads. ` : ''}Each head projects the {d}-dimensional stream to its own queries, keys and values of {valid ? d / config.heads : '—'} dimensions,
          computes an n × n attention matrix ({n} × {n} here), and the heads’ outputs are joined back to {d} dimensions. {num(counts.attentionPerBlock)} parameters per block.
        </p>
        <Link to="/visual-lab/self-attention" className="rounded-xs type-meta text-primary no-underline hover:underline">
          See one head’s arithmetic in the self-attention visualization
        </Link>
      </div>
    )
  }
  if (part === 'ffn') {
    const dff = config.ffMult * d
    return (
      <div className="grid gap-3">
        <h2 className="m-0 type-subheading text-foreground">The same two-layer network at every position</h2>
        {[d, dff, d].map((w, i) => (
          <div key={i} className="flex items-center gap-3">
            <span className="w-16 type-meta text-subtle-foreground">{['input', 'hidden', 'output'][i]}</span>
            <span className={cn('h-3 rounded-xs', i === 1 ? 'bg-data-3' : 'bg-data-1')} style={{ width: `${(w / dff) * 70}%` }} />
            <span className="type-meta text-foreground tabular-nums">{num(w)}</span>
          </div>
        ))}
        <p className="m-0 type-meta text-subtle-foreground">
          {num(counts.ffnPerBlock)} parameters per block, about two thirds of the block. Attention moves information between tokens; the feed-forward layer then works on each token
          by itself.
        </p>
      </div>
    )
  }
  const text: Record<Exclude<Part, 'position' | 'norm' | 'attention' | 'ffn'>, [string, string]> = {
    tokens: ['From text to token ids', `A tokenizer splits text into pieces from a fixed vocabulary of ${num(config.vocab)} entries (GPT-2 uses byte-pair encoding: common words are one token, rare ones several). Each piece becomes an integer id; the model never sees letters.`],
    embedding: ['A lookup table', `The embedding matrix has one row of ${d} numbers per vocabulary entry: ${num(counts.tokenEmbedding)} parameters. A token id selects its row, so the ${n} tokens become an ${n} × ${d} matrix. Training places tokens used alike near each other.`],
    residual: ['The residual stream', `Each block adds its result to its input instead of replacing it, so the ${n} × ${d} stream runs through all ${config.layers} blocks and each one writes a correction into it. Gradients can flow straight back along the additions, which is what lets deep stacks train.`],
    output: ['Scores for every next token', `The final vectors are multiplied by a ${d} × ${num(config.vocab)} matrix${config.tied ? ' (the embedding matrix, reused)' : ` (${num(counts.outputProjection)} parameters of its own)`}, giving each position a score for every vocabulary entry. Softmax turns the last position’s scores into the probability of each possible next token.`],
  }
  const [title, body] = text[part]
  return (
    <div className="grid gap-2">
      <h2 className="m-0 type-subheading text-foreground">{title}</h2>
      <p className="m-0 type-body text-muted-foreground">{body}</p>
    </div>
  )
}

function VectorRow({ label, values }: { label: string; values: number[] }) {
  const max = 3.5
  return (
    <div className="grid grid-cols-[3.5rem_1fr] items-center gap-2">
      <span className="type-meta text-subtle-foreground">{label}</span>
      <div className="grid grid-cols-8 gap-0.5">
        {values.map((v, i) => (
          <span key={i} className="grid h-8 place-items-center rounded-xs type-meta text-foreground tabular-nums" style={{ background: diverging(v / max) }}>
            {v.toFixed(1)}
          </span>
        ))}
      </div>
    </div>
  )
}

function PartExplanation({ part, config }: { part: Part; config: Config }) {
  const eq: Record<Part, string> = {
    tokens: String.raw`\text{“The cat sat …”} \;\mapsto\; (t_1, \dots, t_n), \quad t_i \in \{0, \dots, V - 1\}`,
    embedding: String.raw`x_i = E[t_i], \quad E \in \mathbb{R}^{V \times d}`,
    position:
      config.positional === 'learned'
        ? String.raw`h^{(0)}_i = E[t_i] + P[i], \quad P \in \mathbb{R}^{n_{\text{ctx}} \times d}`
        : String.raw`PE_{(i,\,2k)} = \sin\!\frac{i}{10000^{2k/d}}, \quad PE_{(i,\,2k+1)} = \cos\!\frac{i}{10000^{2k/d}}`,
    norm: String.raw`\operatorname{LN}(x) = \gamma \odot \frac{x - \mu}{\sqrt{\sigma^2 + \epsilon}} + \beta`,
    attention: String.raw`\operatorname{MHA}(X) = \operatorname{Concat}(\text{head}_1, \dots, \text{head}_h)\, W_O, \quad \text{head}_j = \operatorname{softmax}\!\left(\frac{Q_j K_j^{\top}}{\sqrt{d/h}} + M\right) V_j`,
    residual: String.raw`h \leftarrow h + \operatorname{MHA}(\operatorname{LN}(h)), \qquad h \leftarrow h + \operatorname{FFN}(\operatorname{LN}(h))`,
    ffn: String.raw`\operatorname{FFN}(x) = W_2\, \operatorname{GELU}(W_1 x + b_1) + b_2, \quad W_1 \in \mathbb{R}^{${config.ffMult}d \times d}`,
    output: String.raw`p(t_{n+1} \mid t_{\le n}) = \operatorname{softmax}\!\left(\operatorname{LN}(h_n)\, ${config.tied ? 'E^{\\top}' : 'W_U'}\right)`,
  }
  const words: Record<Part, string> = {
    tokens: 'Text in, integers out. Everything after this is arithmetic on vectors.',
    embedding: 'Learned during training like every other weight: the starting meaning of each token.',
    position: 'Attention itself ignores order (shuffle the tokens and each gets the same scores), so the position is added to each token’s vector.',
    norm: 'GPT-2 normalizes before each sublayer (pre-norm), which keeps the stream’s scale steady across many blocks; the 2017 Transformer normalized after.',
    attention: 'The only place tokens exchange information. The mask keeps each position from seeing later ones, so the model can be trained to predict every next token at once.',
    residual: 'Without the additions, a deep stack forgets its input and its gradients fade on the way back.',
    ffn: 'Applied to each position separately, with the same weights. GPT-2 uses the GELU activation, a smooth relative of ReLU.',
    output: 'At generation time the model samples a token from these probabilities, appends it, and runs again.',
  }
  return (
    <div className="grid gap-3">
      <Equation tex={eq[part]} />
      <p className="m-0 type-body text-muted-foreground">{words[part]}</p>
    </div>
  )
}

