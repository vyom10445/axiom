import type { ComponentType } from 'react'
import { VISUALIZATION_CATALOG, type VisualizationInfo } from '@/app/visualizations'
import type { VizId } from '@/app/visualization-concepts'
import type { ParamSpecs } from './params'
import { SPECS as ATTENTION } from './viz/self-attention/spec'
import { SPECS as FORWARD } from './viz/forward-pass/spec'
import { SPECS as DESCENT } from './viz/gradient-descent/spec'
import { SPECS as RAG } from './viz/rag-pipeline/spec'
import { SPECS as TRANSFORMER } from './viz/transformer/spec'

/**
 * Every visualization: its name, summary and icon from the shared catalog (app/visualizations.ts,
 * in reading order), plus what only the Visual Lab needs. Adding one means a folder under viz/
 * with spec.ts (its parameters), math.ts (+ tests) and the component, a catalog entry, and an
 * entry here; TypeScript requires all three. The index, the routes and the parameter controls
 * derive from this list. The component is loaded only when it's opened.
 */
export type VizEntry = VisualizationInfo & {
  concepts: string[]
  /** What the reader can change, in words, for the index. */
  controls: string
  specs: ParamSpecs
  load: () => Promise<{ default: ComponentType }>
}

const LAB: Record<VizId, Omit<VizEntry, keyof VisualizationInfo>> = {
  'gradient-descent': {
    concepts: ['learning rate', 'momentum', 'curvature', 'convergence'],
    controls: 'the surface, learning rate, momentum and starting point',
    specs: DESCENT,
    load: () => import('./viz/gradient-descent/GradientDescent'),
  },
  'forward-pass': {
    concepts: ['weights and biases', 'activations', 'softmax'],
    controls: 'the inputs, every weight and bias, and the activation function',
    specs: FORWARD,
    load: () => import('./viz/forward-pass/ForwardPass'),
  },
  'self-attention': {
    concepts: ['queries, keys and values', 'scaled dot product', 'causal mask'],
    controls: 'the sentence, the attention head, the query scale, scaling and the causal mask',
    specs: ATTENTION,
    load: () => import('./viz/self-attention/SelfAttention'),
  },
  transformer: {
    concepts: ['embeddings', 'positional encoding', 'residual connections', 'feed-forward layers'],
    controls: 'the width, heads, depth, vocabulary, context length and positional encoding',
    specs: TRANSFORMER,
    load: () => import('./viz/transformer/Transformer'),
  },
  'rag-pipeline': {
    concepts: ['chunking', 'vectors and similarity', 'retrieval', 'grounded prompts'],
    controls: 'the document, the question, chunk size and overlap, how many passages are retrieved, and the context budget',
    specs: RAG,
    load: () => import('./viz/rag-pipeline/RagPipeline'),
  },
}

export const VISUALIZATIONS: VizEntry[] = VISUALIZATION_CATALOG.map((info) => ({ ...info, ...LAB[info.id] }))

export function findVisualization(id: string | undefined): VizEntry | undefined {
  return VISUALIZATIONS.find((v) => v.id === id)
}
