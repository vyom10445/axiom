// Typed endpoint functions for the Research Library.
// Types mirror backend/app/schemas/papers.py; keep them in step by hand.

import { apiRequest, apiUpload, apiUrl, type UploadProgress } from '@/lib/api-client'

export type ProcessingStatus = 'uploaded' | 'processing' | 'completed' | 'failed'
export type Confidence = 'high' | 'medium' | 'low'
export type DetectionSource = 'pdf_metadata' | 'pdf_layout' | 'pdf_text'
/** A research source a paper was saved from (Research Discovery). */
export type RecordSource = 'openalex' | 'arxiv'
/** Where a paper field's current value came from (papers.metadata_sources). */
export type FieldSource = 'user' | 'filename' | DetectionSource | RecordSource

/** A value the extractor found. Detection is evidence, not fact: show its confidence. */
export type DetectedValue = {
  value: string | string[]
  source: DetectionSource
  confidence: Confidence
}

export type ExtractedMetadata = {
  title: DetectedValue | null
  authors: DetectedValue | null
  abstract: DetectedValue | null
  doi: DetectedValue | null
  arxiv_id: DetectedValue | null
  keywords: DetectedValue | null
  /** Technical facts: page counts, producer, creator, encryption… */
  document: Record<string, unknown>
  warnings: string[]
  extractor: { library: string; version: string; pipeline_version: number }
}

export type PaperFile = {
  original_filename: string
  content_type: string
  size_bytes: number
  sha256: string
  uploaded_at: string
  processing_status: ProcessingStatus
  /** When failed: encrypted, unreadable, empty_document, no_text_layer, too_many_pages, file_missing, internal_error. */
  processing_error_code: string | null
  processing_error: string | null
  processing_attempts: number
  processing_started_at: string | null
  processed_at: string | null
  page_count: number | null
  extracted_metadata: ExtractedMetadata | null
}

export type Paper = {
  id: string
  owner_id: string
  title: string
  authors: string[]
  abstract: string | null
  publication_year: number | null
  venue: string | null
  doi: string | null
  arxiv_id: string | null
  /** OpenAlex's work id (W…), for papers saved from Research Discovery. */
  openalex_id: string | null
  url: string | null
  file: PaperFile | null
  workspace_ids: string[]
  metadata_sources: Partial<Record<string, FieldSource>>
  /** ISO 8601 with a timezone offset. */
  created_at: string
  updated_at: string
}

export type PaperList = { items: Paper[]; total: number; limit: number; offset: number }

export type PaperSort = 'newest' | 'oldest' | 'title' | 'title_desc'

/** What the catalogue is showing. Mirrors GET /papers' query parameters. */
export type PaperFilters = {
  workspaceId?: string | null
  status?: ProcessingStatus | null
  /** Metadata search: every word must appear in the title, authors, abstract, venue, DOI or arXiv ID. */
  q?: string | null
  sort?: PaperSort
}

/** PATCH body: only the fields that changed. `null` clears a field (never the title). */
export type PaperChanges = Partial<
  Pick<Paper, 'title' | 'authors' | 'abstract' | 'publication_year' | 'venue' | 'doi' | 'arxiv_id' | 'url'>
>

export const STATUS_OPTIONS: readonly { value: ProcessingStatus; label: string }[] = [
  { value: 'completed', label: 'Text extracted' },
  { value: 'failed', label: "Couldn't read text" },
  { value: 'processing', label: 'Reading text' },
  { value: 'uploaded', label: 'Waiting to be read' },
]

export const SORT_OPTIONS: readonly { value: PaperSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'title', label: 'Title A to Z' },
  { value: 'title_desc', label: 'Title Z to A' },
]

/** Mirror the server's limits (schemas/papers.py), so most mistakes are caught before a request. */
export const LIMITS = { title: 500, author: 200, authors: 100, abstract: 10_000, venue: 300, identifier: 255, url: 2048, search: 200 }

export type PaperText = {
  paper_id: string
  page_count: number
  char_count: number
  pages: { page_number: number; text: string }[]
}

/** The library's view of a workspace: enough to name it and to choose it. */
export type WorkspaceOption = { id: string; name: string }

export const PAGE_SIZE = 50
/**
 * Mirrors the server's MAX_UPLOAD_BYTES (20 MiB), so an oversized file is refused
 * before it's sent. The server checks again: this copy is a convenience, not the rule.
 */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

/** Extraction is finished (one way or the other) and won't change without a retry. */
export function isSettled(status: ProcessingStatus): boolean {
  return status === 'completed' || status === 'failed'
}

type ListOptions = PaperFilters & { limit?: number; offset?: number }

export function listPapers(
  signal: AbortSignal,
  { limit = PAGE_SIZE, offset = 0, workspaceId, status, q, sort }: ListOptions = {},
): Promise<PaperList> {
  // URLSearchParams encodes every value, so search text can't break the query string.
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  if (workspaceId) params.set('workspace_id', workspaceId)
  if (status) params.set('status', status)
  if (q?.trim()) params.set('q', q.trim())
  if (sort && sort !== 'newest') params.set('sort', sort)
  return apiRequest<PaperList>(`/papers?${params}`, { signal })
}

export function getPaper(id: string, signal: AbortSignal): Promise<Paper> {
  // encodeURIComponent: the id comes from the URL bar, so treat it as untrusted text.
  return apiRequest<Paper>(`/papers/${encodeURIComponent(id)}`, { signal })
}

export function uploadPaper(
  file: File,
  { workspaceId }: { workspaceId?: string | null },
  options: { onProgress?: (progress: UploadProgress) => void; signal?: AbortSignal } = {},
): Promise<Paper> {
  const form = new FormData()
  form.append('file', file, file.name)
  if (workspaceId) form.append('workspace_id', workspaceId)
  return apiUpload<Paper>('/papers/upload', form, options)
}

/** Every field sent becomes the user's value (extraction won't overwrite it). 409: DOI or arXiv ID taken. */
export function updatePaper(id: string, changes: PaperChanges): Promise<Paper> {
  return apiRequest<Paper>(`/papers/${encodeURIComponent(id)}`, { method: 'PATCH', body: changes })
}

/** Deletes the paper, its extracted text, its workspace links and its stored PDF. */
export function deletePaper(id: string): Promise<void> {
  return apiRequest<void>(`/papers/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/** Idempotent: adding twice (or removing what isn't there) is fine. Both return the updated paper. */
export function addToWorkspace(id: string, workspaceId: string): Promise<Paper> {
  return apiRequest<Paper>(`/papers/${encodeURIComponent(id)}/workspaces/${encodeURIComponent(workspaceId)}`, { method: 'PUT' })
}

export function removeFromWorkspace(id: string, workspaceId: string): Promise<Paper> {
  return apiRequest<Paper>(`/papers/${encodeURIComponent(id)}/workspaces/${encodeURIComponent(workspaceId)}`, { method: 'DELETE' })
}

/** 202: extraction is queued again; the returned paper says "uploaded". 409 if it's running. */
export function retryExtraction(id: string): Promise<Paper> {
  return apiRequest<Paper>(`/papers/${encodeURIComponent(id)}/extraction`, { method: 'POST' })
}

/** 409 unless extraction has completed. */
export function getPaperText(id: string, signal: AbortSignal): Promise<PaperText> {
  return apiRequest<PaperText>(`/papers/${encodeURIComponent(id)}/text`, { signal })
}

/** Where the browser opens the PDF itself (a link, not a fetch). */
export function paperFileUrl(id: string): string {
  return apiUrl(`/papers/${encodeURIComponent(id)}/file`)
}

/**
 * The user's workspaces, to name a paper's links and to choose one at upload.
 * The first 100 (the API's page limit); a paper linked to one beyond that shows
 * a generic name. The Library doesn't import the workspaces feature (features
 * stay independent), so it asks the API for exactly what it needs.
 */
export async function listWorkspaceOptions(signal: AbortSignal): Promise<WorkspaceOption[]> {
  const page = await apiRequest<{ items: WorkspaceOption[] }>('/workspaces?limit=100', { signal })
  return page.items.map(({ id, name }) => ({ id, name }))
}

// --- search by meaning (POST /search, backend/app/schemas/search.py) -------------------------

export type UnsearchableReason = 'no_file' | 'not_extracted' | 'no_text' | 'embedding_pending' | 'embedding_failed' | 'outdated_model'

export type PassageHit = {
  rank: number
  /** Cosine similarity of the search model's vectors: a ranking, not a probability. */
  similarity: number
  paper_id: string
  paper_title: string
  chunk_index: number
  text: string
  section: string | null
  start_page: number
  end_page: number
}

export type PassageSearch = {
  results: PassageHit[]
  searched_paper_count: number
  searched_chunk_count: number
  unsearchable: { paper_id: string; title: string; reason: UnsearchableReason }[]
}

/** The first search after the server starts loads the model, which can take over a minute from a cold disk. */
const SEARCH_TIMEOUT_MS = 180_000

export function searchPassages(query: string, workspaceId: string | null, signal: AbortSignal): Promise<PassageSearch> {
  return apiRequest('/search', { method: 'POST', body: { query, top_k: 10, ...(workspaceId && { workspace_id: workspaceId }) }, signal, timeoutMs: SEARCH_TIMEOUT_MS })
}
