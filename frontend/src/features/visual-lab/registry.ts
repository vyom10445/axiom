import { FileSearch, Grid3x3, Layers, type LucideIcon, Network, TrendingDown } from 'lucide-react'
import type { ComponentType } from 'react'
import type { ParamSpecs } from './params'
import { SPECS as ATTENTION } from './viz/self-attention/spec'
import { SPECS as FORWARD } from './viz/forward-pass/spec'
import { SPECS as DESCENT } from './viz/gradient-descent/spec'
import { SPECS as RAG } from './viz/rag-pipeline/spec'
import { SPECS as TRANSFORMER } from './viz/transformer/spec'

/**
 * Every visualization, in reading order: each one builds on the ones before it. Adding one
 * means a folder under viz/ with spec.ts (its parameters), math.ts (+ tests) and the
 * component, and an entry here. The index, the routes and the parameter controls derive
 * from this list. The component is loaded only when it's opened.
 */
export type VizEntry = {
  id: string
  title: string
  /** One sentence: what you can see and change. */
  summary: string
  concepts: string[]
  /** What the reader can change, in words, for the index. */
  controls: string
  icon: LucideIcon
  specs: ParamSpecs
  load: () => Promise<{ default: ComponentType }>
}

export const VISUALIZATIONS: VizEntry[] = [
  {
    id: 'gradient-descent',
    title: 'Gradient descent',
    summary: 'Watch an optimizer step down a loss surface, and find the learning rate where it stops converging.',
    concepts: ['learning rate', 'momentum', 'curvature', 'convergence'],
    controls: 'the surface, learning rate, momentum and starting point',
    icon: TrendingDown,
    specs: DESCENT,
    load: () => import('./viz/gradient-descent/GradientDescent'),
  },
  {
    id: 'forward-pass',
    title: 'Neural network forward pass',
    summary: 'Set the inputs and weights of a small network and follow the values through each layer to its output.',
    concepts: ['weights and biases', 'activations', 'softmax'],
    controls: 'the inputs, every weight and bias, and the activation function',
    icon: Network,
    specs: FORWARD,
    load: () => import('./viz/forward-pass/ForwardPass'),
  },
  {
    id: 'self-attention',
    title: 'Self-attention',
    summary: 'See how each token scores every other token with queries and keys, and mixes their values into its own.',
    concepts: ['queries, keys and values', 'scaled dot product', 'causal mask'],
    controls: 'the sentence, the attention head, the query scale, scaling and the causal mask',
    icon: Grid3x3,
    specs: ATTENTION,
    load: () => import('./viz/self-attention/SelfAttention'),
  },
  {
    id: 'transformer',
    title: 'Transformer architecture',
    summary: 'Follow a sequence through a decoder-only Transformer, with the shape and parameter count of every part.',
    concepts: ['embeddings', 'positional encoding', 'residual connections', 'feed-forward layers'],
    controls: 'the width, heads, depth, vocabulary, context length and positional encoding',
    icon: Layers,
    specs: TRANSFORMER,
    load: () => import('./viz/transformer/Transformer'),
  },
  {
    id: 'rag-pipeline',
    title: 'Retrieval-augmented generation',
    summary: 'Chunk a document, turn the chunks into vectors, retrieve the closest to a question and assemble the prompt.',
    concepts: ['chunking', 'vectors and similarity', 'retrieval', 'grounded prompts'],
    controls: 'the document, the question, chunk size and overlap, how many passages are retrieved, and the context budget',
    icon: FileSearch,
    specs: RAG,
    load: () => import('./viz/rag-pipeline/RagPipeline'),
  },
]

export function findVisualization(id: string | undefined): VizEntry | undefined {
  return VISUALIZATIONS.find((v) => v.id === id)
}
