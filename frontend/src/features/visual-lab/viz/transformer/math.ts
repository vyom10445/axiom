// A decoder-only Transformer (GPT-2's arrangement: pre-layer-norm blocks, a final layer
// norm): its parameter count, the shape of the data at each stage, sinusoidal positional
// encodings and layer normalization. The counts reproduce GPT-2's published sizes (tests).

export type Config = {
  dModel: number
  heads: number
  layers: number
  ffMult: number
  vocab: number
  context: number
  positional: 'learned' | 'sinusoidal'
  tied: boolean
}

export function headsDivide(config: Pick<Config, 'dModel' | 'heads'>): boolean {
  return config.dModel % config.heads === 0
}

export type Counts = {
  tokenEmbedding: number
  positionEmbedding: number
  /** Per block: Q, K, V and output projections, with biases: 4d² + 4d. */
  attentionPerBlock: number
  /** Per block: d → d_ff → d, with biases. */
  ffnPerBlock: number
  /** Per block: two layer norms, each with a gain and a bias per dimension. */
  normsPerBlock: number
  finalNorm: number
  /** The output projection to the vocabulary: none of its own when tied to the embedding. */
  outputProjection: number
  attention: number
  ffn: number
  norms: number
  total: number
}

export function countParameters(c: Config): Counts {
  const d = c.dModel
  const dff = c.ffMult * d
  const tokenEmbedding = c.vocab * d
  const positionEmbedding = c.positional === 'learned' ? c.context * d : 0
  const attentionPerBlock = 4 * d * d + 4 * d
  const ffnPerBlock = d * dff + dff + dff * d + d
  const normsPerBlock = 2 * 2 * d
  const finalNorm = 2 * d
  const outputProjection = c.tied ? 0 : c.vocab * d
  const attention = c.layers * attentionPerBlock
  const ffn = c.layers * ffnPerBlock
  const norms = c.layers * normsPerBlock + finalNorm
  return {
    tokenEmbedding,
    positionEmbedding,
    attentionPerBlock,
    ffnPerBlock,
    normsPerBlock,
    finalNorm,
    outputProjection,
    attention,
    ffn,
    norms,
    total: tokenEmbedding + positionEmbedding + attention + ffn + norms + outputProjection,
  }
}

/** PE(pos, 2i) = sin(pos / 10000^(2i/d)), PE(pos, 2i+1) = cos(pos / 10000^(2i/d)). */
export function sinusoidal(pos: number, dim: number, dModel: number): number {
  const pair = dim - (dim % 2)
  const angle = pos / 10000 ** (pair / dModel)
  return dim % 2 === 0 ? Math.sin(angle) : Math.cos(angle)
}

export function positionalMatrix(positions: number, dims: number, dModel: number): number[][] {
  return Array.from({ length: positions }, (_, pos) => Array.from({ length: dims }, (_, i) => sinusoidal(pos, i, dModel)))
}

/** LayerNorm with gain 1 and bias 0: subtract the mean, divide by the standard deviation. */
export function layerNorm(x: number[], epsilon = 1e-5): { mean: number; variance: number; y: number[] } {
  const mean = x.reduce((a, b) => a + b, 0) / x.length
  const variance = x.reduce((a, b) => a + (b - mean) ** 2, 0) / x.length
  return { mean, variance, y: x.map((v) => (v - mean) / Math.sqrt(variance + epsilon)) }
}

export const PRESETS: { id: string; name: string; config: Omit<Config, 'positional' | 'tied'> & Partial<Config>; note: string }[] = [
  { id: 'gpt2', name: 'GPT-2 small', config: { dModel: 768, heads: 12, layers: 12, ffMult: 4, vocab: 50257, context: 1024, positional: 'learned', tied: true }, note: '124M parameters (2019)' },
  { id: 'gpt2-medium', name: 'GPT-2 medium', config: { dModel: 1024, heads: 16, layers: 24, ffMult: 4, vocab: 50257, context: 1024, positional: 'learned', tied: true }, note: '355M parameters' },
  {
    id: 'base',
    name: '2017 base sizes',
    config: { dModel: 512, heads: 8, layers: 6, ffMult: 4, vocab: 37000, context: 512, positional: 'sinusoidal', tied: true },
    note: 'The original Transformer base’s sizes, arranged as a decoder only (the original also had an encoder)',
  },
]

/** A count as people say it: 124M, 1.3B. */
export function shortCount(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`
  return String(n)
}
