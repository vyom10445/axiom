import { BookOpenText, ChevronLeft, ExternalLink, FileSearch, Layers, Pencil, Waypoints } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { getModule, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { exactDateTime, fileSize, longDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getPaper, listWorkspaceOptions, paperFileUrl, type Paper, type WorkspaceOption } from './api'
import { DeletePaperDialog } from './DeletePaperDialog'
import { ExtractionPanel } from './ExtractionPanel'
import { PaperEditForm } from './PaperEditForm'
import { PaperStatus } from './PaperStatus'
import { PaperTextView } from './PaperTextView'
import { PaperWorkspaces } from './PaperWorkspaces'
import { CONFIDENCE_LABEL, missingAuthorsNote, provenanceOf, SOURCE_LABEL, type Provenance } from './presentation'
import { pendingIds, useProcessingWatch } from './useProcessingWatch'

const module = getModule('library')

function BackLink() {
  return (
    <Link
      to="/library"
      className="mb-6 -ml-1 inline-flex items-center gap-1 rounded-xs type-body text-muted-foreground no-underline hover:text-foreground [&_svg]:size-4"
    >
      <ChevronLeft aria-hidden="true" /> Library
    </Link>
  )
}

/** /library/:paperId: one paper's record (editable), its workspaces, its PDF, its extraction and its text. */
export function PaperDetailPage() {
  const { paperId = '' } = useParams()
  const fetcher = useCallback((signal: AbortSignal) => getPaper(paperId, signal), [paperId])
  const query = useApiQuery(fetcher)
  const workspaceQuery = useApiQuery(listWorkspaceOptions)
  useDocumentTitle(query.status === 'success' ? query.data.title : module.name)

  const { setData } = query
  const replace = useCallback((paper: Paper) => setData(() => paper), [setData])
  useProcessingWatch(query.status === 'success' ? pendingIds([query.data]) : [], replace)

  return (
    <DocumentLayout>
      <BackLink />
      {query.status === 'loading' && <DetailSkeleton />}
      {query.status === 'error' &&
        // A malformed id (422) means the same thing to the user as a missing one (404).
        (query.error.status === 404 || query.error.status === 422 ? (
          <EmptyState
            icon={FileSearch}
            tone={STAGE_STYLES.collect.text}
            title="Paper not found"
            description="It may have been removed, or the link is incomplete. Everything you've added is listed in the Library."
            actions={
              <Button asChild variant="secondary" size="sm">
                <Link to="/library">Go to the Library</Link>
              </Button>
            }
          />
        ) : (
          <ErrorNotice title="Couldn't load this paper" error={query.error} onRetry={query.reload} />
        ))}
      {query.status === 'success' && (
        <PaperDetail paper={query.data} workspaces={workspaceQuery.status === 'success' ? workspaceQuery.data : null} onChange={replace} />
      )}
    </DocumentLayout>
  )
}

function PaperDetail({ paper, workspaces, onChange }: { paper: Paper; workspaces: readonly WorkspaceOption[] | null; onChange: (p: Paper) => void }) {
  const file = paper.file
  const toast = useToast()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)

  function stopEditing() {
    setEditing(false)
    // Give focus back to the control that opened the form, so keyboard users aren't lost.
    requestAnimationFrame(() => editButton.current?.focus())
  }

  return (
    <article aria-labelledby="paper-title">
      {/* Context row: where this is, and what you can do with the paper. */}
      <div className="mb-5 flex min-h-8 flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-3">
          <ModuleGlyph module={module} size="sm" />
          <span className="type-meta text-muted-foreground">{module.name}</span>
        </span>
        {!editing && (
          <div className="flex flex-wrap items-center gap-2">
            {file && (
              <>
                {/* A route, not an import: the Reader is its own feature. */}
                <Button asChild variant="primary">
                  <Link to={`/reader/${paper.id}`}>
                    <BookOpenText /> Read
                  </Link>
                </Button>
                <Button asChild variant="secondary">
                  <Link to={`/intelligence/${paper.id}`}>
                    <Layers /> Analyze
                  </Link>
                </Button>
                <Button asChild variant="secondary">
                  {/* A plain link: the browser fetches the PDF and shows it in its own viewer. */}
                  <a href={paperFileUrl(paper.id)} target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> Open PDF
                  </a>
                </Button>
              </>
            )}
            <Button asChild variant="secondary">
              <Link to={`/graph?${new URLSearchParams({ node: `paper:${paper.id}`, focus: `paper:${paper.id}` })}`}>
                <Waypoints /> Graph
              </Link>
            </Button>
            <Button ref={editButton} variant="secondary" onClick={() => setEditing(true)}>
              <Pencil /> Edit details
            </Button>
            <DeletePaperDialog
              paper={paper}
              onDeleted={() => {
                toast({ title: 'Paper deleted', description: paper.title, tone: 'success' })
                navigate('/library', { replace: true }) // the deleted page shouldn't stay in history
              }}
            />
          </div>
        )}
      </div>

      {editing ? (
        <PaperEditForm
          paper={paper}
          onCancel={stopEditing}
          onSaved={(updated) => {
            onChange(updated)
            toast({ title: 'Details saved', description: updated.title, tone: 'success' })
            stopEditing()
          }}
        />
      ) : (
      <header className="mb-10">
        <h1 id="paper-title" className="m-0 type-title break-words text-foreground">
          {paper.title}
        </h1>
        <ProvenanceNote provenance={provenanceOf(paper, 'title')} className="mt-2 block" />

        {paper.authors.length > 0 ? (
          <>
            <p className="mt-4 mb-0 type-lead text-muted-foreground">{paper.authors.join(', ')}</p>
            <ProvenanceNote provenance={provenanceOf(paper, 'authors')} className="mt-1 block" />
          </>
        ) : (
          <p className="mt-4 mb-0 type-lead text-subtle-foreground">{missingAuthorsNote(paper)}</p>
        )}

        <dl className="m-0 mt-8 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-2.5 type-body">
          <Fact term="Status">{file ? <PaperStatus paper={paper} /> : 'No PDF attached'}</Fact>
          <Fact term="Added">
            <time dateTime={paper.created_at} title={exactDateTime(paper.created_at)}>
              {longDate(paper.created_at)}
            </time>
          </Fact>
          {file?.page_count != null && <Fact term="Pages">{file.page_count}</Fact>}
          {file && (
            <Fact term="File">
              <span className="break-all">{file.original_filename}</span>{' '}
              <span className="type-meta text-subtle-foreground">{fileSize(file.size_bytes)}</span>
            </Fact>
          )}
          {paper.doi && (
            <Fact term="DOI">
              <ExternalId href={`https://doi.org/${paper.doi}`} label={paper.doi} provenance={provenanceOf(paper, 'doi')} />
            </Fact>
          )}
          {paper.arxiv_id && (
            <Fact term="arXiv">
              <ExternalId href={`https://arxiv.org/abs/${paper.arxiv_id}`} label={paper.arxiv_id} provenance={provenanceOf(paper, 'arxiv_id')} />
            </Fact>
          )}
          {paper.openalex_id && (
            <Fact term="OpenAlex">
              <ExternalId href={`https://openalex.org/${paper.openalex_id}`} label={paper.openalex_id} provenance={null} />
            </Fact>
          )}
          {paper.publication_year && <Fact term="Year">{paper.publication_year}</Fact>}
          {paper.venue && <Fact term="Venue">{paper.venue}</Fact>}
          {paper.url && (
            <Fact term="Web page">
              <ExternalId href={paper.url} label={paper.url} provenance={null} />
            </Fact>
          )}
          <Fact term="Workspaces">
            <PaperWorkspaces paper={paper} workspaces={workspaces} onChange={onChange} />
          </Fact>
        </dl>
      </header>
      )}

      {paper.abstract && !editing && (
        <section aria-labelledby="abstract-title" className="mb-10 border-t border-border pt-8">
          <h2 id="abstract-title" className="m-0 type-heading text-foreground">
            Abstract
          </h2>
          <ProvenanceNote provenance={provenanceOf(paper, 'abstract')} className="mt-1 block" />
          <p className="mt-4 mb-0 max-w-reading type-lead whitespace-pre-line text-foreground">{paper.abstract}</p>
        </section>
      )}

      {file && <ExtractionPanel paper={paper} onChange={onChange} />}
      {file?.processing_status === 'completed' && <PaperTextView paperId={paper.id} />}

    </article>
  )
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-subtle-foreground">{term}</dt>
      <dd className="m-0 min-w-0 text-foreground">{children}</dd>
    </>
  )
}

function ExternalId({ href, label, provenance }: { href: string; label: string; provenance: Provenance | null }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-3">
      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-xs break-all text-primary no-underline hover:underline">
        {label}
        <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
      </a>
      {provenance && <ProvenanceNote provenance={provenance} />}
    </span>
  )
}

/**
 * Where an automatically filled value came from and how sure the extractor was,
 * shown right under the value. Nothing for values the user entered.
 */
function ProvenanceNote({ provenance, className }: { provenance: Provenance | null; className?: string }) {
  if (!provenance) return null
  const parts = [SOURCE_LABEL[provenance.source]]
  if (provenance.confidence) parts.push(CONFIDENCE_LABEL[provenance.confidence].toLowerCase())
  return <span className={cn('type-meta text-subtle-foreground', className)}>{parts.join(', ')}</span>
}

function DetailSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-4">
      <span className="skeleton h-7 w-40" />
      <span className="skeleton mt-2 h-9 w-3/4" />
      <span className="skeleton h-4 w-1/2" />
      <span className="skeleton mt-4 h-4 w-2/3" />
      <span className="skeleton h-4 w-1/3" />
      <span className="sr-only" role="status">
        Loading paper
      </span>
    </div>
  )
}
