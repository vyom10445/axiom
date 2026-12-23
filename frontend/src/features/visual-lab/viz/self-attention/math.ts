// Single-head scaled dot-product self-attention on a toy example small enough to read.
//
// The token vectors are NOT from a trained model: each word gets five hand-set features
// with a name, so every query, key, value and score can be read off. The head matrices
// are hand-set too, each to look for one relation, as trained heads are often found to.

export const FEATURES = ['entity', 'agent', 'predicate', 'pronoun', 'function word'] as const

const W = (entity: number, agent: number, predicate: number, pronoun: number, fn: number) => [entity, agent, predicate, pronoun, fn]

export const LEXICON: Record<string, number[]> = {
  the: W(0, 0, 0, 0, 1),
  on: W(0, 0, 0, 0, 1),
  because: W(0, 0, 0, 0, 1),
  was: W(0, 0, 0.4, 0, 0.6),
  it: W(0.3, 0, 0, 1, 0),
  cat: W(1, 0.9, 0, 0, 0),
  mat: W(1, 0, 0, 0, 0),
  sat: W(0, 0, 1, 0, 0),
  tired: W(0, 0, 0.8, 0, 0),
  robot: W(1, 0.9, 0, 0, 0),
  box: W(1, 0, 0, 0, 0),
  lifted: W(0, 0, 1, 0, 0),
  strong: W(0, 0, 0.8, 0, 0),
}

export const SENTENCES: Record<string, string> = {
  cat: 'The cat sat on the mat because it was tired',
  robot: 'The robot lifted the box because it was strong',
}

export function tokenize(sentence: string): string[] {
  return sentence.toLowerCase().split(/\s+/).filter(Boolean)
}

export function embed(tokens: string[]): number[][] {
  return tokens.map((t) => {
    const v = LEXICON[t]
    if (!v) throw new Error(`No toy embedding for "${t}"`)
    return v
  })
}

export type HeadId = 'reference' | 'subject' | 'none'

/** Query and key: d_k = 2 dimensions; value: d_v = 3 (entity, agent, predicate). */
export type Head = { name: string; WQ: number[][]; WK: number[][]; WV: number[][]; looksFor: string }

const WV = [
  [1, 0, 0, 0, 0],
  [0, 1, 0, 0, 0],
  [0, 0, 1, 0, 0],
]
export const VALUE_DIMS = ['entity', 'agent', 'predicate'] as const

export const HEADS: Record<HeadId, Head> = {
  // A pronoun's query asks for entities that act (agents); keys advertise that.
  reference: {
    name: 'Pronoun to noun',
    WQ: [
      [0, 0, 0, 2, 0],
      [0, 0, 0, 1, 0],
    ],
    WK: [
      [1, 1.5, 0, 0, 0],
      [0, 0, 0, 0, -1],
    ],
    WV,
    looksFor: 'A pronoun’s query matches keys of nouns that act. Other tokens’ queries are zero in this head.',
  },
  // A predicate's query asks for its agent.
  subject: {
    name: 'Verb to subject',
    WQ: [
      [0, 0, 2, 0, 0],
      [0, 0, 1, 0, 0],
    ],
    WK: [
      [0.5, 2, 0, 0, 0],
      [0, 0, 0, 0, -1],
    ],
    WV,
    looksFor: 'A verb’s or adjective’s query matches the key of the noun doing it. Other tokens’ queries are zero in this head.',
  },
  // Before training: every query is zero, so every score is equal.
  none: {
    name: 'Untrained',
    WQ: [
      [0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0],
    ],
    WK: [
      [1, 1.5, 0, 0, 0],
      [0, 0, 0, 0, -1],
    ],
    WV,
    looksFor: 'All query weights are 0, so every score is 0 and softmax spreads attention evenly.',
  },
}

const project = (Wm: number[][], x: number[]) => Wm.map((row) => row.reduce((s, w, j) => s + w * x[j], 0))
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0)

/** Softmax over a row; −∞ entries (masked) get exactly 0. */
export function softmax(row: number[]): number[] {
  const m = Math.max(...row)
  const e = row.map((v) => (v === -Infinity ? 0 : Math.exp(v - m)))
  const total = e.reduce((a, b) => a + b, 0)
  return e.map((v) => v / total)
}

export type Attention = {
  Q: number[][]
  K: number[][]
  V: number[][]
  /** q·k before scaling and masking. */
  dots: number[][]
  /** What enters softmax: scaled, with −∞ where masked. */
  scores: number[][]
  /** Attention weights: each row sums to 1. */
  weights: number[][]
  /** Each token's output: Σ_j weight_ij v_j. */
  output: number[][]
  dk: number
}

/** softmax(Q Kᵀ / √d_k + M) V, with Q = X W_Qᵀ · s. */
export function attend(X: number[][], head: Head, options: { scaled: boolean; causal: boolean; sharpness: number }): Attention {
  const Q = X.map((x) => project(head.WQ, x).map((v) => v * options.sharpness))
  const K = X.map((x) => project(head.WK, x))
  const V = X.map((x) => project(head.WV, x))
  const dk = head.WQ.length
  const divisor = options.scaled ? Math.sqrt(dk) : 1
  const dots = Q.map((q) => K.map((k) => dot(q, k)))
  const scores = dots.map((row, i) => row.map((d, j) => (options.causal && j > i ? -Infinity : d / divisor)))
  const weights = scores.map(softmax)
  const output = weights.map((w) => V[0].map((_, d) => w.reduce((s, wij, j) => s + wij * V[j][d], 0)))
  return { Q, K, V, dots, scores, weights, output, dk }
}
