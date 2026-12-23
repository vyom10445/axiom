// How Library data reads to people: status names, author lines, provenance.
// Pure functions (no React), so every view words things the same way.

import type { Confidence, FieldSource, Paper, ProcessingStatus } from './api'

export type StatusTone = 'pending' | 'done' | 'failed'

type StatusText = { label: string; tone: StatusTone }

const STATUS: Record<ProcessingStatus, StatusText> = {
  uploaded: { label: 'Waiting to be read', tone: 'pending' },
  processing: { label: 'Reading text', tone: 'pending' },
  completed: { label: 'Text extracted', tone: 'done' },
  failed: { label: "Couldn't read text", tone: 'failed' },
}

/** Short names for failures, for a list row. The server's message has the full reason. */
const FAILURE_LABEL: Record<string, string> = {
  encrypted: 'Password protected',
  no_text_layer: 'Scanned, no text layer',
  empty_document: 'No text found',
  unreadable: 'Damaged or unreadable',
  too_many_pages: 'Too many pages',
  file_missing: 'Stored file missing',
}

export function paperStatus(paper: Paper): StatusText {
  const file = paper.file
  if (!file) return { label: 'No PDF', tone: 'done' }
  if (file.processing_status === 'failed') {
    return { label: FAILURE_LABEL[file.processing_error_code ?? ''] ?? STATUS.failed.label, tone: 'failed' }
  }
  return STATUS[file.processing_status]
}

/** "Ashish Vaswani, Noam Shazeer, Niki Parmar and 5 more". */
export function authorLine(authors: readonly string[], shown = 3): string {
  if (authors.length <= shown + 1) return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(authors)
  return `${authors.slice(0, shown).join(', ')} and ${authors.length - shown} more`
}

/**
 * What the list says when a paper has no authors: whether the extractor found
 * candidates it wasn't sure enough to apply, or found nothing.
 */
export function missingAuthorsNote(paper: Paper): string {
  const detected = paper.file?.extracted_metadata?.authors
  return detected ? 'Authors detected, not confirmed' : 'No authors recorded'
}

export const SOURCE_LABEL: Record<FieldSource, string> = {
  user: 'Entered by you',
  filename: 'From the file name',
  pdf_metadata: "From the PDF's document properties",
  pdf_layout: "From the first page's layout",
  pdf_text: "From the paper's text",
  openalex: "From OpenAlex's record",
  arxiv: "From arXiv's record",
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
}

export const CONFIDENCE_MEANING: Record<Confidence, string> = {
  high: 'Two independent signals agree, or the PDF labels it explicitly.',
  medium: 'One plausible signal. Worth checking against the PDF.',
  low: 'A guess from the layout. Not applied to the paper.',
}

export type Provenance = { source: FieldSource; confidence: Confidence | null }

/**
 * Where a paper field's value came from, and how sure the extractor was.
 * `null` for values the user entered (or fields without a recorded source),
 * which need no qualification.
 */
export function provenanceOf(paper: Paper, field: 'title' | 'authors' | 'abstract' | 'doi' | 'arxiv_id'): Provenance | null {
  const source = paper.metadata_sources[field]
  if (!source || source === 'user') return null
  const detected = paper.file?.extracted_metadata?.[field]
  const confidence = detected && detected.source === source ? detected.confidence : null
  return { source, confidence }
}
