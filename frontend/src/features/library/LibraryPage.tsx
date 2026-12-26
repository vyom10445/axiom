import { FolderSearch, LibraryBig, SearchX, TextSearch } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { listPapers, listWorkspaceOptions, STATUS_OPTIONS, type Paper, type PaperFilters, type PaperSort, type ProcessingStatus } from './api'
import { CatalogueToolbar, type CatalogueView } from './CatalogueToolbar'
import { PaperCatalogue, PaperCatalogueSkeleton } from './PaperCatalogue'
import { UploadIntake } from './UploadIntake'
import { pendingIds, useProcessingWatch } from './useProcessingWatch'
import { useUploadQueue } from './useUploadQueue'

const module = getModule('library')
const stage = getStage(module.stage)

/**
 * /library: add papers, and find them again. The view (search, status,
 * workspace, sort) is in the URL: `?q=&status=&workspace=&sort=`. The values
 * are passed to the API as they are; the server validates them, and an invalid
 * one (a hand-edited or outdated link) gets its own explanation.
 *
 * State, and where it lives:
 *   view           the URL's query string (useSearchParams): the single source
 *   papers         the server's page for that view (useApiQuery; refetched when the view changes)
 *   workspaces     names for the links, choices for the upload and filter (useApiQuery)
 *   uploads        files waiting, uploading or refused (useUploadQueue)
 *   processing     fresh copies of papers still being read (useProcessingWatch),
 *                  merged into `papers` as they arrive
 *   newIds         which rows were uploaded here, to mark them "New"
 */
export function LibraryPage() {
  useDocumentTitle(module.name)
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const view: CatalogueView = {
    q: searchParams.get('q') ?? '',
    status: searchParams.get('status') ?? '',
    sort: searchParams.get('sort') ?? '',
    workspace: searchParams.get('workspace') ?? '',
  }
  const workspaceId = view.workspace || null
  const searching = view.q !== '' || view.status !== ''
  // Only in the default view (newest first, nothing filtered except the workspace)
  // is it certain where a new upload belongs: at the top.
  const defaultOrder = !searching && (view.sort === '' || view.sort === 'newest')

  const { q, status, sort } = view
  const filters: PaperFilters = useMemo(
    () => ({ workspaceId, q: q || null, status: (status || null) as ProcessingStatus | null, sort: (sort || 'newest') as PaperSort }),
    [workspaceId, q, status, sort],
  )
  const fetchPapers = useCallback((signal: AbortSignal) => listPapers(signal, filters), [filters])
  const papers = useApiQuery(fetchPapers)
  const workspaceQuery = useApiQuery(listWorkspaceOptions)
  const workspaces = workspaceQuery.status === 'success' ? workspaceQuery.data : null
  const workspaceById = useMemo(() => (workspaces ? new Map(workspaces.map((w) => [w.id, w])) : null), [workspaces])
  const currentWorkspace = workspaceId ? workspaceById?.get(workspaceId) : undefined

  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set())
  const [loadingMore, setLoadingMore] = useState(false)
  const { setData } = papers

  /** Put a fresh copy of a paper in the list (or at the top, if it's new). */
  const upsert = useCallback(
    (paper: Paper) =>
      setData((list) => {
        const index = list.items.findIndex((p) => p.id === paper.id)
        if (index === -1) return { ...list, items: [paper, ...list.items], total: list.total + 1 }
        const items = list.items.slice()
        items[index] = paper
        return { ...list, items }
      }),
    [setData],
  )

  /**
   * Replace the list with the server's current page for this view, without the
   * loading skeleton: used after uploads, when where the new papers belong in a
   * sorted or filtered view is the server's decision, not ours.
   */
  const refreshQuietly = useCallback(async () => {
    try {
      const next = await listPapers(new AbortController().signal, filters)
      setData(() => next)
    } catch {
      // The rows shown are still valid; the next navigation or reload catches up.
    }
  }, [filters, setData])

  const uploads = useUploadQueue({
    onUploaded(paper) {
      setNewIds((ids) => new Set(ids).add(paper.id))
      if (defaultOrder && (!workspaceId || paper.workspace_ids.includes(workspaceId))) upsert(paper)
    },
    onBatchDone(added) {
      if (!defaultOrder) void refreshQuietly()
      toast(
        added.length === 1
          ? { title: 'Paper uploaded', description: added[0].title, tone: 'success' }
          : { title: `${added.length} papers uploaded`, description: 'Their text is being read now.', tone: 'success' },
      )
    },
  })

  // Rows stay where they are while their status changes, even under a status
  // filter: a row vanishing while you look at it is worse than a slightly stale filter.
  useProcessingWatch(papers.status === 'success' ? pendingIds(papers.data.items) : [], upsert)

  // A file dropped anywhere else on the page would make the browser navigate
  // to it (leaving Axiom). Only the intake accepts drops; elsewhere, ignore them.
  useEffect(() => {
    const ignore = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }
    window.addEventListener('dragover', ignore)
    window.addEventListener('drop', ignore)
    return () => {
      window.removeEventListener('dragover', ignore)
      window.removeEventListener('drop', ignore)
    }
  }, [])

  /**
   * Change part of the view. Typing a search replaces the history entry (Back
   * shouldn't step through every word); choosing a filter or sort adds one.
   */
  const changeView = useCallback(
    (changes: Partial<CatalogueView>) => {
      // Start from the address bar, not from `searchParams`: the router hands the
      // updater the query string of the last *render*, so two changes made before
      // React re-renders (a filter, then a sort) would undo each other.
      const next = new URLSearchParams(window.location.search)
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      setSearchParams(next, { replace: Object.keys(changes).every((key) => key === 'q') })
    },
    [setSearchParams],
  )
  const clearSearch = () => changeView({ q: '', status: '' })
  const clearAll = () => setSearchParams({})

  async function loadMore() {
    if (papers.status !== 'success') return
    setLoadingMore(true)
    try {
      const next = await listPapers(new AbortController().signal, { ...filters, offset: papers.data.items.length })
      setData((list) => {
        const seen = new Set(list.items.map((p) => p.id))
        return { ...next, items: [...list.items, ...next.items.filter((p) => !seen.has(p.id))] }
      })
    } catch (error) {
      toast({ title: "Couldn't load more papers", description: error instanceof ApiError ? error.message : undefined, tone: 'danger' })
    } finally {
      setLoadingMore(false)
    }
  }

  const error = papers.status === 'error' ? papers.error : null
  const workspaceMissing = error?.status === 404 && workspaceId !== null
  const invalidView = error?.status === 422
  const libraryEmpty = papers.status === 'success' && papers.data.total === 0 && !searching && !workspaceId
  const statusLabel = STATUS_OPTIONS.find((o) => o.value === view.status)?.label

  return (
    <DocumentLayout>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', STAGE_STYLES[module.stage].text)}>{stage.name}</span>}
        title={module.name}
        description="Every paper you work with, kept in one place. Upload a PDF and its text and details are read so the other modules can use it."
        actions={
          libraryEmpty ? undefined : (
            <Button asChild variant="secondary">
              <Link to={`/library/search${workspaceId ? `?workspace=${encodeURIComponent(workspaceId)}` : ''}`}>
                <TextSearch /> Search inside papers
              </Link>
            </Button>
          )
        }
      />

      <div className="grid gap-10">
        <UploadIntake
          key={workspaceId ?? 'all'} // a new workspace filter resets the upload target to it
          queue={uploads}
          workspaces={workspaces}
          initialWorkspaceId={workspaceMissing || invalidView ? null : workspaceId}
        />

        <section aria-labelledby="papers-title" aria-busy={papers.status === 'loading'}>
          <div className="mb-3 flex items-baseline gap-3">
            <h2 id="papers-title" className="m-0 type-heading text-foreground">
              {currentWorkspace ? `Papers in ${currentWorkspace.name}` : 'Your papers'}
            </h2>
            {/* role="status": screen readers hear the new count when a search or filter changes it. */}
            <span role="status" className="type-meta text-subtle-foreground">
              {papers.status === 'success' && papers.data.total > 0 && (searching ? `${papers.data.total} found` : papers.data.total === 1 ? '1 paper' : `${papers.data.total} papers`)}
            </span>
          </div>

          {!libraryEmpty && <CatalogueToolbar view={view} onChange={changeView} workspaces={workspaces} />}

          {papers.status === 'loading' && (
            <>
              <PaperCatalogueSkeleton />
              <p className="sr-only" role="status">
                Loading papers
              </p>
            </>
          )}

          {error &&
            (workspaceMissing ? (
              <EmptyState
                icon={FolderSearch}
                tone={STAGE_STYLES.orchestrate.text}
                title="Workspace not found"
                description="It may have been deleted, or the link is incomplete. Your other papers are still in the Library."
                actions={
                  <Button variant="secondary" size="sm" onClick={() => changeView({ workspace: '' })}>
                    Show all papers
                  </Button>
                }
              />
            ) : invalidView ? (
              <EmptyState
                icon={SearchX}
                tone={STAGE_STYLES.collect.text}
                title="This view can't be shown"
                description={`The link asks for a status or sort order the Library doesn't have. Statuses are ${STATUS_OPTIONS.map((o) => `“${o.label}”`).join(', ')}; papers can be sorted by upload date or title. Clear the filters to see your papers.`}
                actions={
                  <Button variant="secondary" size="sm" onClick={clearAll}>
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <ErrorNotice title="Couldn't load your papers" error={error} onRetry={papers.reload} />
            ))}

          {papers.status === 'success' && papers.data.items.length === 0 &&
            (searching ? (
              <EmptyState
                icon={SearchX}
                tone={STAGE_STYLES.collect.text}
                title={view.q ? `No papers match “${view.q}”` : 'No papers match this filter'}
                description={[
                  'Search looks for every word in titles, authors, abstracts, venues, DOIs and arXiv IDs',
                  statusLabel && `, among papers whose status is “${statusLabel}”`,
                  currentWorkspace && ` in ${currentWorkspace.name}`,
                  '. Try fewer or shorter words.',
                ]
                  .filter(Boolean)
                  .join('')}
                actions={
                  <Button variant="secondary" size="sm" onClick={clearSearch}>
                    Clear search and filters
                  </Button>
                }
              />
            ) : workspaceId ? (
              <EmptyState
                icon={LibraryBig}
                tone={STAGE_STYLES.collect.text}
                preview="list"
                title={currentWorkspace ? `No papers in ${currentWorkspace.name} yet` : 'No papers in this workspace yet'}
                description="Upload papers while this workspace is chosen above, or add existing ones to it from a paper's page."
                actions={
                  <Button variant="secondary" size="sm" onClick={() => changeView({ workspace: '' })}>
                    Show all papers
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={LibraryBig}
                tone={STAGE_STYLES.collect.text}
                preview="list"
                title="Your library is empty"
                description="Upload a PDF above to add your first paper. Its text is extracted page by page, and its title, authors and abstract are detected where the file makes them clear."
              />
            ))}

          {papers.status === 'success' && papers.data.items.length > 0 && (
            <>
              <PaperCatalogue papers={papers.data.items} workspaces={workspaceById} newIds={newIds} />
              {papers.data.items.length < papers.data.total && (
                <div className="mt-4 flex items-center gap-3">
                  <Button variant="secondary" onClick={loadMore} loading={loadingMore}>
                    Show more
                  </Button>
                  <span className="type-meta text-subtle-foreground">
                    Showing {papers.data.items.length} of {papers.data.total}
                  </span>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </DocumentLayout>
  )
}
