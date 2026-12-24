// The Research Graph's API shapes. Mirrors backend/app/schemas/research_graph.py; keep them
// in step by hand. No imports, so the pure modules and their tests can use these types too.

export type NodeKind = 'paper' | 'author' | 'method' | 'dataset' | 'metric' | 'topic' | 'concept'
export type EdgeKind = 'wrote' | 'uses' | 'compares' | 'dataset' | 'metric' | 'topic' | 'concept' | 'cites'
export type OpenAlexStatus = 'found' | 'not_found' | 'not_linked' | 'no_identifier'

/** One record an edge was drawn from. Which fields are set depends on `source`. */
export type GraphEvidence = {
  source: 'metadata' | 'analysis' | 'openalex' | 'pdf'
  name?: string | null
  position?: number | null
  /** Where the paper's author list came from (its metadata_sources entry). */
  origin?: string | null
  aspect?: string | null
  aspect_title?: string | null
  label?: string | null
  text?: string | null
  status?: 'stated' | 'inferred' | null
  /** The analysis item names it as a point of comparison. */
  baseline?: boolean | null
  /** OpenAlex's score for a topic or keyword, 0–1. */
  score?: number | null
  primary?: boolean | null
  work_id?: string | null
  matched?: 'arxiv_id' | 'doi' | 'title' | null
  match?: string | null
  excerpt?: string | null
  pages: string[]
}

export type GraphOpenAlex = {
  status: OpenAlexStatus
  work_id?: string | null
  matched_by?: 'openalex_id' | 'doi' | 'arxiv_doi' | null
  title?: string | null
  references?: number | null
  fetched_at?: string | null
}

export type GraphPaper = {
  year: number | null
  venue: string | null
  authors: string[]
  analyzed: boolean
  has_text: boolean
  reference_list: boolean
  openalex: GraphOpenAlex
}

export type GraphNode = {
  id: string
  kind: NodeKind
  label: string
  paper_id: string | null
  names: string[]
  /** How many papers of the graph it's linked to. */
  papers: number
  paper?: GraphPaper | null
  topic?: { subfield: string | null; field: string | null } | null
}

export type GraphEdge = { id: string; kind: EdgeKind; source: string; target: string; evidence: GraphEvidence[] }

export type ResearchGraph = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  papers_in_scope: number
  truncated: boolean
  max_papers: number
  workspace: { id: string; name: string } | null
}

export type OpenAlexLink = {
  paper_id: string
  status: 'found' | 'not_found'
  work_id: string | null
  matched_by: 'openalex_id' | 'doi' | 'arxiv_doi' | null
  title: string | null
  topics: number
  keywords: number
  references: number
  fetched_at: string
}

export type Workspace = { id: string; name: string }
