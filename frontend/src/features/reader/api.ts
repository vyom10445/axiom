// Typed endpoint functions for the Intelligent Reader.
//
// The Reader reads the same paper records and stored PDFs as the Library: there
// is one paper store (GET /papers, GET /papers/{id}/file). Features don't import
// each other, so the Reader declares the slice of a paper it shows. These types
// mirror backend/app/schemas/papers.py; keep them in step by hand.

import { apiRequest, apiUrl } from '@/lib/api-client'

/** Where a field's value came from (papers.metadata_sources): the user, automatic detection, or a research source's record. */
type FieldSource = 'user' | 'filename' | 'pdf_metadata' | 'pdf_layout' | 'pdf_text' | 'openalex' | 'arxiv'

export type ReaderPaper = {
  id: string
  title: string
  authors: string[]
  abstract: string | null
  publication_year: number | null
  venue: string | null
  doi: string | null
  arxiv_id: string | null
  file: {
    original_filename: string
    size_bytes: number
    page_count: number | null
  } | null
  metadata_sources: Partial<Record<string, FieldSource>>
  created_at: string
}

export function getPaper(id: string, signal: AbortSignal): Promise<ReaderPaper> {
  // encodeURIComponent: the id comes from the URL bar, so treat it as untrusted text.
  return apiRequest<ReaderPaper>(`/papers/${encodeURIComponent(id)}`, { signal })
}

/**
 * The slice of the paper's stored analysis (backend/app/schemas/paper_analysis.py) the Reader
 * needs to suggest Visual Lab visualizations: free to read, never generated from here.
 * Rejects with a 404 ApiError when the paper hasn't been analyzed.
 */
export type ReaderAnalysis = {
  sections: { key: string; title: string; items: { text: string; label: string | null; status: 'stated' | 'inferred' | 'unsupported'; sources: number[] }[] }[]
  passages: { number: number; page_label: string }[]
}

export function getAnalysis(id: string, signal: AbortSignal): Promise<ReaderAnalysis> {
  return apiRequest<ReaderAnalysis>(`/papers/${encodeURIComponent(id)}/analysis`, { signal })
}

export const RECENT_LIMIT = 50

/** The most recently added papers, for choosing one to read. */
export function listRecentPapers(signal: AbortSignal): Promise<{ items: ReaderPaper[]; total: number }> {
  return apiRequest(`/papers?limit=${RECENT_LIMIT}`, { signal })
}

/**
 * The stored PDF. pdf.js fetches it itself (with Range requests, so it can start
 * drawing before the whole file arrives); a link with this URL opens the
 * browser's own viewer.
 */
export function paperFileUrl(id: string): string {
  return apiUrl(`/papers/${encodeURIComponent(id)}/file`)
}

// --- Questions about the paper (POST /papers/{id}/questions) ---------------------
// Mirrors backend/app/schemas/paper_qa.py. Every source is a real passage of this
// paper; `cited` says whether the answer cites it. A claim's citations are the
// model's attribution, not a verified judgment that the passage supports it.

export type AnswerStatus = 'answered' | 'partial' | 'insufficient_evidence' | 'no_relevant_passages'

export type AnswerSource = {
  number: number
  cited: boolean
  paper_id: string
  paper_title: string
  /** "p. 4" or "pp. 4–5": PDF pages, as the Reader numbers them. */
  page_label: string
  kind: 'retrieved' | 'abstract' | 'conclusion'
  similarity: number | null
  chunk_index: number
  text: string
  section: string | null
  start_page: number
  start_offset: number
  end_page: number
  end_offset: number
}

export type ClaimStatus = 'cited' | 'uncited' | 'insufficient' | 'no_claim'

export type AnswerClaim = {
  text: string
  citations: number[]
  status: ClaimStatus
  unmatched_numbers: string[]
  unmatched_quotes: string[]
  invalid_citations: number[]
}

export type AnswerBlock = {
  type: 'paragraph' | 'list_item' | 'heading'
  depth: number
  number: number | null
  claims: AnswerClaim[]
}

export type PaperAnswer = {
  paper_id: string
  question: string
  answer: string
  status: AnswerStatus
  sources: AnswerSource[]
  grounding: { checked: string[]; cited_numbers: number[]; invalid_citations: number[]; uncited: boolean; says_insufficient: boolean }
  model: string | null
  truncated: boolean
  passages_retrieved: number
  passages_omitted: number
  below_threshold: number
  notes: string[]
  blocks: AnswerBlock[]
  attribution: { claims: number; cited: number; uncited: number; insufficient: number; with_unmatched_evidence: number }
  usage: { input_tokens: number | null; output_tokens: number | null; latency_ms: number | null }
}

/** The model can take a while (and the backend retries a busy one), so allow longer than the default. */
const QUESTION_TIMEOUT_MS = 120_000

export function askQuestion(paperId: string, question: string, signal?: AbortSignal): Promise<PaperAnswer> {
  return apiRequest<PaperAnswer>(`/papers/${encodeURIComponent(paperId)}/questions`, {
    method: 'POST',
    body: { question },
    signal,
    timeoutMs: QUESTION_TIMEOUT_MS,
  })
}
