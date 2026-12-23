// Typed endpoint functions for Research Intelligence (structured paper analysis).
// Mirrors backend/app/schemas/paper_analysis.py; keep them in step by hand.
// Features don't import each other, so the paper slice shown here is declared here.

import { apiRequest } from '@/lib/api-client'

export type ItemStatus = 'stated' | 'inferred' | 'unsupported'
export type SectionStatus = 'found' | 'not_found' | 'unsupported'
export type StaleReason = 'analyzer_changed' | 'file_changed' | 'reprocessed' | 'embeddings_changed'

export type AnalysisItem = {
  text: string
  label: string | null
  basis: 'stated' | 'inferred'
  /** stated / inferred: cites at least one real passage. unsupported: never a finding. */
  status: ItemStatus
  sources: number[]
  invalid_sources: number[]
  unmatched_numbers: string[]
  unmatched_quotes: string[]
}

export type AnalysisSection = {
  key: string
  title: string
  status: SectionStatus
  not_found: string | null
  items: AnalysisItem[]
}

export type AnalysisPassage = {
  number: number
  chunk_index: number
  kind: 'retrieved' | 'abstract' | 'conclusion'
  section: string | null
  /** "p. 4" or "pp. 4–5": PDF pages, as the Reader numbers them. */
  page_label: string
  text: string
  start_page: number
  start_offset: number
  end_page: number
  end_offset: number
}

export type PaperAnalysis = {
  paper_id: string
  paper_title: string
  sections: AnalysisSection[]
  passages: AnalysisPassage[]
  coverage: { passages_analyzed: number; passages_omitted: number; paper_chunks: number; pages: number[] }
  model: string
  analyzer_version: number
  generated_at: string
  stale: StaleReason | null
  checked: string[]
  usage: { input_tokens: number | null; output_tokens: number | null; latency_ms: number | null }
}

export type AnalysisSummary = { paper_id: string; generated_at: string; model: string; stale: StaleReason | null; sections_found: number }

export type IntelligencePaper = {
  id: string
  title: string
  authors: string[]
  publication_year: number | null
  file: { page_count: number | null; processing_status: string; embedding_status: string | null } | null
  created_at: string
}

export function getPaper(id: string, signal: AbortSignal): Promise<IntelligencePaper> {
  return apiRequest<IntelligencePaper>(`/papers/${encodeURIComponent(id)}`, { signal })
}

export const PAPER_LIMIT = 100

export function listPapers(signal: AbortSignal): Promise<{ items: IntelligencePaper[]; total: number }> {
  return apiRequest(`/papers?limit=${PAPER_LIMIT}`, { signal })
}

export function listAnalyses(signal: AbortSignal): Promise<{ items: AnalysisSummary[] }> {
  return apiRequest('/analyses', { signal })
}

/** The stored analysis. Rejects with a 404 ApiError when the paper hasn't been analyzed. */
export function getAnalysis(paperId: string, signal: AbortSignal): Promise<PaperAnalysis> {
  return apiRequest<PaperAnalysis>(`/papers/${encodeURIComponent(paperId)}/analysis`, { signal })
}

/** One language-model request (plus the backend's retries when the model is busy). */
const ANALYZE_TIMEOUT_MS = 180_000

export function analyzePaper(paperId: string): Promise<PaperAnalysis> {
  return apiRequest<PaperAnalysis>(`/papers/${encodeURIComponent(paperId)}/analysis`, { method: 'POST', timeoutMs: ANALYZE_TIMEOUT_MS })
}
