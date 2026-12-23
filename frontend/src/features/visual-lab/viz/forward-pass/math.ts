// A small fully connected network, 2 → 3 → 2, and its forward pass. Everything the
// visualization shows (pre-activations, activations, probabilities, the output map) is
// computed here.

export type Activation = 'relu' | 'sigmoid' | 'tanh'

export const ACTIVATIONS: Record<Activation, { name: string; f: (z: number) => number; tex: string }> = {
  relu: { name: 'ReLU', f: (z) => Math.max(0, z), tex: String.raw`\sigma(z) = \max(0, z)` },
  sigmoid: { name: 'Sigmoid', f: (z) => 1 / (1 + Math.exp(-z)), tex: String.raw`\sigma(z) = \frac{1}{1 + e^{-z}}` },
  tanh: { name: 'tanh', f: (z) => Math.tanh(z), tex: String.raw`\sigma(z) = \tanh z = \frac{e^{z} - e^{-z}}{e^{z} + e^{-z}}` },
}

export type Weights = {
  /** Hidden layer: 3 rows (neurons) × 2 columns (inputs). */
  W1: number[][]
  b1: number[]
  /** Output layer: 2 rows × 3 columns. */
  W2: number[][]
  b2: number[]
}

/** Example weights, set by hand (not trained) so each hidden neuron reacts to a different
 * direction of the input: the output map then has a visible shape. */
export const DEFAULT_WEIGHTS: Weights = {
  W1: [
    [1.2, -0.8],
    [-0.6, 1.4],
    [0.9, 0.9],
  ],
  b1: [0.1, -0.2, -0.5],
  W2: [
    [1.5, -1.1, 0.8],
    [-1.2, 1.3, -0.4],
  ],
  b2: [0, 0.2],
}

export function matVec(W: number[][], x: number[]): number[] {
  return W.map((row) => row.reduce((sum, w, j) => sum + w * x[j], 0))
}

/** Softmax, shifted by the maximum so large logits can't overflow exp(). */
export function softmax(z: number[]): number[] {
  const m = Math.max(...z)
  const e = z.map((v) => Math.exp(v - m))
  const total = e.reduce((a, b) => a + b, 0)
  return e.map((v) => v / total)
}

export type Pass = {
  x: number[]
  /** Hidden pre-activations z¹ = W¹x + b¹ and activations a¹ = σ(z¹). */
  z1: number[]
  a1: number[]
  /** Output logits z² = W²a¹ + b² and probabilities p = softmax(z²). */
  z2: number[]
  p: number[]
}

export function forward(weights: Weights, x: number[], activation: Activation): Pass {
  const f = ACTIVATIONS[activation].f
  const z1 = matVec(weights.W1, x).map((v, i) => v + weights.b1[i])
  const a1 = z1.map(f)
  const z2 = matVec(weights.W2, a1).map((v, i) => v + weights.b2[i])
  return { x, z1, a1, z2, p: softmax(z2) }
}

/** The probability of class 1 over a grid of inputs: what function the network computes. */
export function outputMap(weights: Weights, activation: Activation, n: number, range: readonly [number, number]): number[][] {
  const [lo, hi] = range
  return Array.from({ length: n }, (_, row) => {
    const x2 = hi - ((hi - lo) * row) / (n - 1) // top row is the largest x₂
    return Array.from({ length: n }, (_, col) => forward(weights, [lo + ((hi - lo) * col) / (n - 1), x2], activation).p[0])
  })
}
