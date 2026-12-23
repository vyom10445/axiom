// Typed endpoint functions for Research Gap Intelligence.
// Mirrors backend/app/schemas/gap_analysis.py; keep them in step by hand.
// Features don't import each other, so the paper, analysis and workspace slices used
// here are declared here.

import { apiRequest } from '@/lib/api-client'

export const GAP_MIN = 2
export const GAP_MAX = 10
export const LETTERS = 'ABCDEFGHIJ'

export type GapKind = 'repeated_limitation' | 'underexplored_direction' | 'methodological_weakness' | 'conflicting_findings' | 'opportunity'
/** How a gap is known, checked by the server and never higher than the model's claim. */
export type Level = 'stated' | 'pattern' | 'hypothesis'
export type GapStatus = Level | 'unsupported'
export type GapProblem = 'no_valid_sources' | 'needs_two_papers' | 'named_paper_not_cited'
export type GapStaleReason = 'finder_changed' | 'paper_removed' | 'analysis_changed' | 'workspace_changed'

export type GapPaper = {
  letter: string
  paper_id: string
  title: string
  publication_year: number | null
  analysis_generated_at: string
  analysis_stale: string | null
}

export type Gap = {
  kind: GapKind
  title: string
  description: string
  /** The model's explanation of why the evidence points to it. */
  rationale: string
  research_question: string | null
  search_query: string | null
  basis: Level
  level: Level
  /** The checked level, or unsupported: never shown as a gap. */
  status: GapStatus
  adjustment: { from: Level; reason: 'opportunity_is_hypothesis' | 'not_stated_in_cited_passages' | 'one_paper_cited'; papers: string[] } | null
  papers: string[]
  sources: { letter: string; number: number }[]
  invalid_sources: string[]
  problems: GapProblem[]
  uncited_papers: string[]
  overclaims: string[]
  /** It describes every paper in the set but cites fewer of them. */
  speaks_for_all: boolean
  miscounts: string[]
  unmatched_numbers: string[]
  unmatched_quotes: string[]
}

export type StatedItem = { text: string; label: string | null; sources: number[]; unmatched_numbers: string[]; unmatched_quotes: string[] }

export type GapPassage = {
  number: number
  section: string | null
  /** "p. 4" or "pp. 4–5": PDF pages, as the Reader numbers them. */
  page_label: string
  text: string
  start_page: number
  end_page: number
  supplied: boolean
}

export type Corpus = {
  size: number
  workspace: { id: string; name: string } | null
  not_analyzed: { paper_id: string; title: string }[]
  years: [number, number] | null
  aspects: { key: string; title: string; found: string[] }[]
  passages_supplied: number
  passages_omitted: number
}

export type GapAnalysis = {
  id: string
  papers: GapPaper[]
  corpus: Corpus
  gaps: Gap[]
  stated: { letter: string; limitations: StatedItem[]; future_directions: StatedItem[] }[]
  passages: Record<string, GapPassage[]>
  model: string
  finder_version: number
  generated_at: string
  stale: GapStaleReason | null
  checked: string[]
  usage: { input_tokens: number | null; output_tokens: number | null; latency_ms: number | null }
}

export type GapAnalysisSummary = {
  id: string
  papers: GapPaper[]
  workspace: { id: string; name: string } | null
  generated_at: string
  model: string
  stale: GapStaleReason | null
  counts: Record<Level, number>
}

export function listGapAnalyses(signal: AbortSignal): Promise<{ items: GapAnalysisSummary[] }> {
  return apiRequest('/gap-analyses', { signal })
}

export function getGapAnalysis(id: string, signal: AbortSignal): Promise<GapAnalysis> {
  return apiRequest<GapAnalysis>(`/gap-analyses/${encodeURIComponent(id)}`, { signal })
}

/** One language-model request (plus the backend's retries when the model is busy). */
const FIND_TIMEOUT_MS = 180_000

/** The papers (lettered in this order) or a workspace's analyzed papers. The same set again replaces its gap analysis (same id). */
export function findGaps(corpus: { paper_ids: string[] } | { workspace_id: string }): Promise<GapAnalysis> {
  return apiRequest<GapAnalysis>('/gap-analyses', { method: 'POST', body: corpus, timeoutMs: FIND_TIMEOUT_MS })
}

export function deleteGapAnalysis(id: string): Promise<void> {
  return apiRequest<void>(`/gap-analyses/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// --- the corpus picker's inputs (Library papers, analyses, workspaces) ----------------------

export const PAPER_LIMIT = 100

export type CorpusPaper = { id: string; title: string; publication_year: number | null; workspace_ids: string[] }
export type AnalysisSummary = { paper_id: string; generated_at: string; stale: string | null }
export type Workspace = { id: string; name: string }

export function listPapers(signal: AbortSignal): Promise<{ items: CorpusPaper[]; total: number }> {
  return apiRequest(`/papers?limit=${PAPER_LIMIT}`, { signal })
}

export function listAnalyses(signal: AbortSignal): Promise<{ items: AnalysisSummary[] }> {
  return apiRequest('/analyses', { signal })
}

export function listWorkspaces(signal: AbortSignal): Promise<{ items: Workspace[]; total: number }> {
  return apiRequest('/workspaces?limit=100', { signal })
}
