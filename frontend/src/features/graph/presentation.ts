// The Research Graph's words for its node and edge kinds, and where records came from.
// Kept out of the component files (fast refresh wants those to export only components).

import type { EdgeKind, GraphEdge, GraphEvidence, NodeKind } from './types.ts'

export const KIND_LABEL: Record<NodeKind, { one: string; many: string }> = {
  paper: { one: 'Paper', many: 'Papers' },
  topic: { one: 'Topic', many: 'Topics' },
  concept: { one: 'Concept', many: 'Concepts' },
  method: { one: 'Model or technique', many: 'Models and techniques' },
  dataset: { one: 'Dataset', many: 'Datasets' },
  metric: { one: 'Metric', many: 'Metrics' },
  author: { one: 'Author', many: 'Authors' },
}

/** Where each kind comes from, for the legend and the inspector. */
export const KIND_SOURCE: Record<NodeKind, string> = {
  paper: 'Your Library.',
  topic: 'OpenAlex’s topics: its classifier assigns them, with a score, not the paper.',
  concept: 'OpenAlex’s keywords: its classifier assigns them, with a score, not the paper.',
  method: 'Named in the paper’s analysis: its contributions, methodology, or models and techniques.',
  dataset: 'Named in the datasets of the paper’s analysis.',
  metric: 'Named in the evaluation metrics of the paper’s analysis.',
  author: 'The paper’s author list. Authors are matched by name, so two people with one name appear as one.',
}

/** How an edge reads from each end: [from its source, from its target]. */
const EDGE_PHRASE: Record<EdgeKind, [string, string]> = {
  wrote: ['Wrote', 'Authors'],
  uses: ['Uses', 'Used by'],
  compares: ['Compares against', 'A point of comparison in'],
  dataset: ['Uses the dataset', 'Used by'],
  metric: ['Measured with', 'Measures'],
  topic: ['About', 'Topic of'],
  concept: ['Discusses', 'Discussed in'],
  cites: ['Cites', 'Cited by'],
}

export function edgePhrase(edge: Pick<GraphEdge, 'kind' | 'source'>, from: string): string {
  const [forward, backward] = EDGE_PHRASE[edge.kind]
  return edge.source === from ? forward : backward
}

const ORIGIN: Record<string, string> = {
  user: 'as you entered it',
  arxiv: 'from arXiv’s record',
  openalex: 'from OpenAlex’s record',
  pdf_metadata: 'detected in the PDF’s metadata',
  pdf_layout: 'detected on the PDF’s first page',
  pdf_text: 'detected in the PDF’s text',
  filename: 'from the file name',
}

/** One line saying which record an edge came from. */
export function evidenceSource(evidence: GraphEvidence): string {
  switch (evidence.source) {
    case 'metadata': {
      const origin = evidence.origin ? ORIGIN[evidence.origin] : null
      return `Number ${evidence.position ?? '?'} in the paper’s author list${origin ? `, ${origin}` : ''}`
    }
    case 'analysis':
      return `The analysis, ${evidence.aspect_title ?? 'an aspect'}${evidence.pages.length ? `, ${evidence.pages.join(', ')}` : ''}`
    case 'openalex':
      if (evidence.work_id) return `OpenAlex’s citation index lists it among the works cited (${evidence.work_id})`
      return `OpenAlex’s classifier, score ${(evidence.score ?? 0).toFixed(2)}${evidence.primary ? ', its primary topic' : ''}`
    case 'pdf': {
      const how = evidence.matched === 'arxiv_id' ? 'its arXiv id' : evidence.matched === 'doi' ? 'its DOI' : 'its full title'
      return `The citing PDF’s reference list names ${how}${evidence.pages.length ? `, ${evidence.pages.join(', ')}` : ''}`
    }
  }
}

export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`
}

/** OpenAlex's page for a node's record, when it has one. */
export function openAlexUrl(nodeId: string, workId?: string | null): string | null {
  if (workId) return `https://openalex.org/${workId}`
  const [kind, id] = [nodeId.slice(0, nodeId.indexOf(':')), nodeId.slice(nodeId.indexOf(':') + 1)]
  if (kind === 'topic') return `https://openalex.org/${id}`
  if (kind === 'concept') return `https://openalex.org/keywords/${id}`
  return null
}
