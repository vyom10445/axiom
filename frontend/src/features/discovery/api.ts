// Typed endpoint functions for Research Discovery: search OpenAlex or arXiv, save to the Library.
// Mirrors backend/app/schemas/discovery.py; keep them in step by hand.
// Features don't import each other, so the slice of a Library paper shown here is declared here.

import { apiRequest } from '@/lib/api-client'

export type SourceName = 'openalex' | 'arxiv'
export type SearchMode = 'topic' | 'title' | 'author' | 'keywords'
export type SortOrder = 'relevance' | 'newest' | 'most_cited'
export type PdfStatus = 'saved' | 'not_requested' | 'not_available' | 'failed'

/** The server's limits (schemas/discovery.py). */
export const LIMITS = { query: 300, perPage: 20, maxResults: 1000 } as const

export type SourceInfo = {
  name: SourceName
  label: string
  /** What the source holds and what it gives, in one sentence. */
  coverage: string
  sorts: readonly SortOrder[]
}

export const SOURCES: readonly SourceInfo[] = [
  {
    name: 'openalex',
    label: 'OpenAlex',
    coverage: 'About 480 million works from every field: journals, conferences, books and preprints. A PDF only when a free copy is known.',
    sorts: ['relevance', 'newest', 'most_cited'],
  },
  {
    name: 'arxiv',
    label: 'arXiv',
    coverage: 'Preprints in physics, mathematics, computer science, statistics and related fields, each with a free PDF. No citation counts.',
    sorts: ['relevance', 'newest'],
  },
]

export const MODES: readonly { value: SearchMode; label: string; hint: string; placeholder: string }[] = [
  { value: 'topic', label: 'Topic', hint: 'Anywhere the source searches, best matches first', placeholder: 'A research question or topic' },
  { value: 'title', label: 'Title', hint: 'Words in the title', placeholder: 'Words from the title' },
  { value: 'author', label: 'Author', hint: 'A name as printed on papers', placeholder: 'An author’s name' },
  { value: 'keywords', label: 'Keywords', hint: 'Every word in the title or abstract', placeholder: 'Keywords, all of which must appear' },
]

export const SORT_LABEL: Record<SortOrder, string> = {
  relevance: 'Best match',
  newest: 'Newest first',
  most_cited: 'Most cited',
}

export type DiscoveryResult = {
  source: SourceName
  source_id: string
  title: string
  authors: string[]
  authors_truncated: boolean
  /** null: the source has none (OpenAlex leaves out many publishers' abstracts). */
  abstract: string | null
  /** YYYY-MM-DD as the source gives it; for arXiv, the first submission. */
  publication_date: string | null
  publication_year: number | null
  venue: string | null
  doi: string | null
  arxiv_id: string | null
  openalex_id: string | null
  url: string | null
  /** Where the source says a PDF is. Checked only when saved. */
  pdf_url: string | null
  open_access: boolean | null
  cited_by_count: number | null
  kind: string | null
  /** The Library paper with the same DOI, arXiv or OpenAlex id. */
  library_paper_id: string | null
}

export type DiscoverySearch = {
  source: SourceName
  mode: SearchMode
  query: string
  sort: SortOrder
  page: number
  per_page: number
  total: number
  /** How many of `total` paging can reach (at most 1000). */
  reachable: number
  has_more: boolean
  skipped: number
  cached: boolean
  results: DiscoveryResult[]
}

export type SearchParams = { source: SourceName; q: string; mode: SearchMode; sort: SortOrder; page: number }

export function searchPapers(signal: AbortSignal, params: SearchParams): Promise<DiscoverySearch> {
  const query = new URLSearchParams({
    source: params.source,
    q: params.q,
    mode: params.mode,
    sort: params.sort,
    page: String(params.page),
    per_page: String(LIMITS.perPage),
  })
  // arXiv spaces requests 3 seconds apart, and either source can be slow: more than the default 15 s.
  return apiRequest<DiscoverySearch>(`/discovery/search?${query}`, { signal, timeoutMs: 45_000 })
}

/** The slice of the saved Library paper this feature shows. */
export type SavedPaper = { id: string; title: string; file: { id: string } | null }

export type SaveResponse = { paper: SavedPaper; pdf_status: PdfStatus; pdf_detail: string | null }

/**
 * Save a result to the Library. Only its ids are sent: the server looks the record up
 * itself, so a client can't make it store invented metadata or fetch an arbitrary URL.
 */
export function savePaper(result: Pick<DiscoveryResult, 'source' | 'source_id'>, includePdf: boolean): Promise<SaveResponse> {
  return apiRequest<SaveResponse>('/discovery/papers', {
    method: 'POST',
    body: { source: result.source, source_id: result.source_id, include_pdf: includePdf },
    // A PDF download (up to 20 MB) happens inside this request.
    timeoutMs: includePdf ? 120_000 : 30_000,
  })
}
