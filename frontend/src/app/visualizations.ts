import { FileSearch, Grid3x3, Layers, type LucideIcon, Network, TrendingDown } from 'lucide-react'
import type { VizId } from './visualization-concepts'

/**
 * The Visual Lab's visualizations, named once (as modules.ts names the modules): the Visual
 * Lab adds their parameters and components (features/visual-lab/registry.ts), and other
 * modules link to them (paper recommendations) without importing the Visual Lab. In reading
 * order: each one builds on the ones before it.
 */
export type VisualizationInfo = {
  id: VizId
  title: string
  /** One sentence: what you can see and change. */
  summary: string
  icon: LucideIcon
}

export const VISUALIZATION_CATALOG: VisualizationInfo[] = [
  {
    id: 'gradient-descent',
    title: 'Gradient descent',
    summary: 'Watch an optimizer step down a loss surface, and find the learning rate where it stops converging.',
    icon: TrendingDown,
  },
  {
    id: 'forward-pass',
    title: 'Neural network forward pass',
    summary: 'Set the inputs and weights of a small network and follow the values through each layer to its output.',
    icon: Network,
  },
  {
    id: 'self-attention',
    title: 'Self-attention',
    summary: 'See how each token scores every other token with queries and keys, and mixes their values into its own.',
    icon: Grid3x3,
  },
  {
    id: 'transformer',
    title: 'Transformer architecture',
    summary: 'Follow a sequence through a decoder-only Transformer, with the shape and parameter count of every part.',
    icon: Layers,
  },
  {
    id: 'rag-pipeline',
    title: 'Retrieval-augmented generation',
    summary: 'Chunk a document, turn the chunks into vectors, retrieve the closest to a question and assemble the prompt.',
    icon: FileSearch,
  },
]

export function getVisualizationInfo(id: VizId): VisualizationInfo {
  return VISUALIZATION_CATALOG.find((v) => v.id === id)!
}

export function visualizationHref(id: VizId, query = ''): string {
  return `/visual-lab/${id}${query ? `?${query}` : ''}`
}
