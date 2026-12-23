// Typed endpoint functions for the Intelligent Reader.
//
// The Reader reads the same paper records and stored PDFs as the Library: there
// is one paper store (GET /papers, GET /papers/{id}/file). Features don't import
// each other, so the Reader declares the slice of a paper it shows. These types
// mirror backend/app/schemas/papers.py; keep them in step by hand.

import { apiRequest, apiUrl } from '@/lib/api-client'

/** Where a field's value came from (papers.metadata_sources): the user, or automatic detection. */
type FieldSource = 'user' | 'filename' | 'pdf_metadata' | 'pdf_layout' | 'pdf_text'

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
