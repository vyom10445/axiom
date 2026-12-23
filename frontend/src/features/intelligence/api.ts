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

// --- comparisons (backend/app/schemas/paper_comparison.py) --------------------------------

export const COMPARE_MIN = 2
export const COMPARE_MAX = 5

export type ComparisonStaleReason = 'comparator_changed' | 'paper_removed' | 'analysis_changed'
export type StatementKind = 'similarity' | 'difference' | 'conflict'
export type StatementProblem = 'no_valid_sources' | 'one_paper_cited' | 'named_paper_not_cited' | 'paper_has_nothing_for_this_aspect'

export type ComparedPaper = {
  letter: string
  paper_id: string
  title: string
  publication_year: number | null
  analysis_generated_at: string
  analysis_stale: string | null
}

export type ComparisonStatement = {
  kind: StatementKind
  text: string
  basis: 'stated' | 'inferred'
  /** stated / inferred: cites real passages of every paper it involves (at least two). unsupported: never a finding. */
  status: ItemStatus
  papers: string[]
  sources: { letter: string; number: number }[]
  invalid_sources: string[]
  problems: StatementProblem[]
  uncited_papers: string[]
  absent_papers: string[]
  unmatched_numbers: string[]
  unmatched_quotes: string[]
}

export type ComparisonCell = {
  letter: string
  /** not_found: the paper's analysis found nothing for this dimension (missing information, not a difference). */
  status: 'found' | 'not_found'
  items: { text: string; label: string | null; status: 'stated' | 'inferred'; sources: number[]; unmatched_numbers: string[]; unmatched_quotes: string[] }[]
}

export type ComparisonDimension = {
  key: string
  title: string
  aspect: string
  comparable: boolean
  cells: ComparisonCell[]
  statements: ComparisonStatement[]
  /** The model's own note: uncited, so not shown as a finding. */
  note: string | null
}

export type ComparisonPassage = AnalysisPassage & { supplied: boolean }

export type PaperComparison = {
  id: string
  papers: ComparedPaper[]
  dimensions: ComparisonDimension[]
  passages: Record<string, ComparisonPassage[]>
  coverage: { passages_supplied: number; passages_omitted: number }
  model: string
  comparator_version: number
  generated_at: string
  stale: ComparisonStaleReason | null
  checked: string[]
  usage: { input_tokens: number | null; output_tokens: number | null; latency_ms: number | null }
}

export type ComparisonSummary = {
  id: string
  papers: ComparedPaper[]
  generated_at: string
  model: string
  stale: ComparisonStaleReason | null
  counts: Record<StatementKind, number>
}

export function listComparisons(signal: AbortSignal): Promise<{ items: ComparisonSummary[] }> {
  return apiRequest('/comparisons', { signal })
}

export function getComparison(id: string, signal: AbortSignal): Promise<PaperComparison> {
  return apiRequest<PaperComparison>(`/comparisons/${encodeURIComponent(id)}`, { signal })
}

/** One language-model request. Comparing the same papers again replaces their comparison (same id). */
export function comparePapers(paperIds: string[]): Promise<PaperComparison> {
  return apiRequest<PaperComparison>('/comparisons', { method: 'POST', body: { paper_ids: paperIds }, timeoutMs: ANALYZE_TIMEOUT_MS })
}

export function deleteComparison(id: string): Promise<void> {
  return apiRequest<void>(`/comparisons/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
