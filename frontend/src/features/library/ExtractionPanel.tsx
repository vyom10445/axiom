import { Check, CircleAlert, RotateCw, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { STAGE_STYLES } from '@/app/modules'
import { useToast } from '@/components/feedback/toast-context'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api-client'
import { exactDateTime, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { retryExtraction, updatePaper, type DetectedValue, type Paper } from './api'
import { CONFIDENCE_LABEL, CONFIDENCE_MEANING, SOURCE_LABEL } from './presentation'

const FIELD_LABEL = {
  title: 'Title',
  authors: 'Authors',
  abstract: 'Abstract',
  doi: 'DOI',
  arxiv_id: 'arXiv ID',
  keywords: 'Keywords',
} as const

type Field = keyof typeof FIELD_LABEL

type Unapplied = { field: Field; detected: DetectedValue; reason: string }

/** Failures that would repeat on another attempt with the same file and extractor. */
const PERMANENT_FAILURES = new Set(['encrypted', 'no_text_layer', 'empty_document', 'too_many_pages'])

/**
 * Values the extractor found that the paper doesn't use, and why: too uncertain,
 * the user's own value takes precedence, or there's no field for it yet. Showing
 * them (labelled) is more honest than hiding them, and more honest than applying them.
 */
function unappliedValues(paper: Paper): Unapplied[] {
  const metadata = paper.file?.extracted_metadata
  if (!metadata) return []
  const result: Unapplied[] = []
  for (const field of Object.keys(FIELD_LABEL) as Field[]) {
    const detected = metadata[field]
    if (!detected) continue
    if (field === 'keywords') {
      result.push({ field, detected, reason: "Kept for reference: papers don't have keywords yet" })
      continue
    }
    const source = paper.metadata_sources[field]
    if (source === detected.source) continue // applied: shown on the paper itself
    let reason = 'Not applied'
    if (detected.confidence === 'low') reason = 'Not applied: too uncertain'
    else if (source === 'user') reason = 'Not applied: you entered your own'
    else if (source === 'openalex' || source === 'arxiv') reason = "Not applied: the paper keeps its source's record"
    result.push({ field, detected, reason })
  }
  return result
}

/** The text-extraction section of a paper: what's happening, what failed, what was found. */
export function ExtractionPanel({ paper, onChange }: { paper: Paper; onChange: (p: Paper) => void }) {
  const toast = useToast()
  const [pending, setPending] = useState(false)
  const [adopting, setAdopting] = useState<Field | null>(null)
  const file = paper.file!
  const status = file.processing_status
  const metadata = file.extracted_metadata
  const unapplied = unappliedValues(paper)
  // "Try again" only where another attempt could succeed; otherwise a quiet "Extract again".
  const worthRetrying = status === 'failed' && !PERMANENT_FAILURES.has(file.processing_error_code ?? '')

  /**
   * Accept a detected value as the user's own: one PATCH with exactly that value.
   * From then on it's "entered by you" and extraction won't change it.
   */
  async function adopt(field: Exclude<Field, 'keywords'>, value: DetectedValue['value']) {
    setAdopting(field)
    try {
      onChange(await updatePaper(paper.id, { [field]: value }))
      toast({ title: `${FIELD_LABEL[field]} saved`, description: paper.title, tone: 'success' })
    } catch (error) {
      // 409: another paper already has this DOI or arXiv ID (likely the same paper twice).
      toast({ title: `Couldn't save the ${FIELD_LABEL[field].toLowerCase()}`, description: error instanceof ApiError ? error.message : undefined, tone: 'danger' })
    } finally {
      setAdopting(null)
    }
  }

  async function runAgain() {
    setPending(true)
    try {
      onChange(await retryExtraction(paper.id))
      toast({ title: 'Extraction started', description: paper.title, tone: 'success' })
    } catch (error) {
      // 409: another run is already in progress, which is fine; the status will update.
      toast({
        title: "Couldn't start extraction",
        description: error instanceof ApiError ? error.message : undefined,
        tone: error instanceof ApiError && error.status === 409 ? 'warning' : 'danger',
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-labelledby="extraction-title" className="mb-10 border-t border-border pt-8">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="extraction-title" className="m-0 type-heading text-foreground">
          Text extraction
        </h2>
        {(status === 'completed' || status === 'failed') && (
          <Button variant={worthRetrying ? 'secondary' : 'ghost'} size="sm" onClick={runAgain} loading={pending}>
            <RotateCw /> {worthRetrying ? 'Try again' : 'Extract again'}
          </Button>
        )}
      </div>

      {(status === 'uploaded' || status === 'processing') && (
        <div role="status" className="max-w-reading">
          <p className="m-0 type-body text-foreground">{status === 'uploaded' ? 'Waiting to be read…' : 'Reading the text, page by page…'}</p>
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className={cn('h-full w-2/5 rounded-full motion-safe:animate-[progress-sweep_1.2s_var(--ease-out)_infinite]', STAGE_STYLES.collect.bg)} />
          </div>
          <p className="m-0 mt-2 type-meta text-subtle-foreground">This page updates by itself when it's done.</p>
        </div>
      )}

      {status === 'failed' && (
        <div role="alert" className="flex max-w-reading items-start gap-3 rounded-md border border-destructive/35 bg-destructive/6 p-4">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0">
            <p className="m-0 type-subheading text-foreground">No text could be read from this PDF</p>
            <p className="m-0 mt-1 type-body text-muted-foreground">{file.processing_error}</p>
            <p className="m-0 mt-2 type-meta text-subtle-foreground">
              The PDF itself is stored and can still be opened. Attempt {file.processing_attempts}
              {file.processed_at && (
                <>
                  , <time dateTime={file.processed_at} title={exactDateTime(file.processed_at)}>{timeAgo(file.processed_at)}</time>
                </>
              )}
              .
            </p>
          </div>
        </div>
      )}

      {status === 'completed' && metadata && (
        <div className="grid gap-6">
          <p className="m-0 max-w-reading type-body text-muted-foreground">
            Text read from {metadata.document.page_count === 1 ? '1 page' : `${String(metadata.document.page_count)} pages`}
            {file.processed_at && (
              <>
                {' '}
                <time dateTime={file.processed_at} title={exactDateTime(file.processed_at)}>
                  {timeAgo(file.processed_at)}
                </time>
              </>
            )}{' '}
            with {metadata.extractor.library} {metadata.extractor.version}.
          </p>

          {metadata.warnings.length > 0 && (
            <ul className="m-0 grid max-w-reading list-none gap-2 p-0">
              {metadata.warnings.map((warning) => (
                <li key={warning} className="flex items-start gap-2.5 type-body text-muted-foreground">
                  <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
                  {warning}
                </li>
              ))}
            </ul>
          )}

          {unapplied.length > 0 && (
            <div>
              <h3 className="m-0 type-subheading text-foreground">Detected but not applied</h3>
              <p className="m-0 mt-1 max-w-reading type-body text-muted-foreground">
                Found in the PDF, but not used for this paper. Check them against the document; if one is right, use it and it becomes yours.
              </p>
              <dl className="m-0 mt-3 grid divide-y divide-border overflow-hidden rounded-md bg-card shadow-raised">
                {unapplied.map(({ field, detected, reason }) => (
                  <div key={field} className="grid gap-1 px-4 py-3 md:grid-cols-[8rem_minmax(0,1fr)] md:gap-x-4">
                    <dt className="type-meta text-subtle-foreground md:pt-0.5">{FIELD_LABEL[field]}</dt>
                    <dd className="m-0 min-w-0">
                      <span className="block type-body break-words text-foreground">
                        {Array.isArray(detected.value) ? detected.value.join(', ') : detected.value}
                      </span>
                      <span className="mt-1 block type-meta text-subtle-foreground">
                        {SOURCE_LABEL[detected.source]}, {CONFIDENCE_LABEL[detected.confidence].toLowerCase()}. {reason}.
                      </span>
                      {field !== 'keywords' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="mt-2"
                          onClick={() => adopt(field, detected.value)}
                          loading={adopting === field}
                        >
                          <Check /> {field === 'authors' ? 'Use these authors' : `Use this ${FIELD_LABEL[field].toLowerCase()}`}
                        </Button>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          <details className="max-w-reading type-meta text-subtle-foreground">
            <summary className="w-fit cursor-pointer rounded-xs text-muted-foreground hover:text-foreground">What the confidence levels mean</summary>
            <dl className="m-0 mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5">
              {(['high', 'medium', 'low'] as const).map((level) => (
                <div key={level} className="contents">
                  <dt className="text-muted-foreground">{CONFIDENCE_LABEL[level]}</dt>
                  <dd className="m-0">{CONFIDENCE_MEANING[level]}</dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      )}
    </section>
  )
}
