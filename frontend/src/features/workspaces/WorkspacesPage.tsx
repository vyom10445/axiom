import { FolderOpen } from 'lucide-react'
import { useState } from 'react'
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
import { listWorkspaces, type Workspace } from './api'
import { WorkspaceComposer } from './WorkspaceComposer'
import { WorkspaceLedger, WorkspaceLedgerSkeleton } from './WorkspaceLedger'

const module = getModule('workspace')
const stage = getStage(module.stage)

// Module level, so the function is stable and useApiQuery fetches once per mount.
const fetchFirstPage = (signal: AbortSignal) => listWorkspaces(signal)

/**
 * /workspace: the user's workspaces, newest activity first, with the composer
 * on top. Everything shown comes from GET /api/v1/workspaces.
 *
 * State lives in three places:
 *   query          the server's list (loading → success | error), from useApiQuery
 *   newIds         which rows were created here (UI only, to mark them "New")
 *   loadingMore    whether the next page is being fetched
 */
export function WorkspacesPage() {
  useDocumentTitle(module.name)
  const toast = useToast()
  const query = useApiQuery(fetchFirstPage)
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set())
  const [loadingMore, setLoadingMore] = useState(false)

  function handleCreated(workspace: Workspace) {
    // The server answered with the full record, so insert it instead of refetching.
    // It's the most recently updated workspace, so it belongs at the top.
    query.setData((list) => ({ ...list, items: [workspace, ...list.items], total: list.total + 1 }))
    setNewIds((ids) => new Set(ids).add(workspace.id))
  }

  async function loadMore() {
    if (query.status !== 'success') return
    setLoadingMore(true)
    try {
      // offset = rows already shown. Rows created here are the newest, so they're
      // also first in the server's order and the offset stays correct.
      const next = await listWorkspaces(new AbortController().signal, { offset: query.data.items.length })
      query.setData((list) => {
        const seen = new Set(list.items.map((w) => w.id))
        return { ...next, items: [...list.items, ...next.items.filter((w) => !seen.has(w.id))] }
      })
    } catch (error) {
      toast({
        title: "Couldn't load more workspaces",
        description: error instanceof ApiError ? error.message : undefined,
        tone: 'danger',
      })
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <DocumentLayout>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', STAGE_STYLES[module.stage].text)}>{stage.name}</span>}
        title={module.name}
        description="One workspace per line of research. Each gathers its sources now, and its notes, experiments and agent runs as those modules arrive."
      />

      <div className="grid gap-10">
        <WorkspaceComposer onCreated={handleCreated} autoFocus={query.status === 'success' && query.data.total === 0} />

        <section aria-labelledby="workspaces-title" aria-busy={query.status === 'loading'}>
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <h2 id="workspaces-title" className="m-0 type-heading text-foreground">
              Your workspaces
            </h2>
            {query.status === 'success' && query.data.total > 0 && (
              <p className="m-0 type-meta text-subtle-foreground">
                {query.data.total === 1 ? '1 workspace' : `${query.data.total} workspaces`}
              </p>
            )}
          </div>

          {query.status === 'loading' && (
            <>
              <WorkspaceLedgerSkeleton />
              <p className="sr-only" role="status">
                Loading workspaces
              </p>
            </>
          )}

          {query.status === 'error' && (
            <ErrorNotice title="Couldn't load your workspaces" error={query.error} onRetry={query.reload} />
          )}

          {query.status === 'success' && query.data.items.length === 0 && (
            <EmptyState
              icon={FolderOpen}
              tone={STAGE_STYLES.orchestrate.text}
              preview="list"
              title="No workspaces yet"
              description="Name your first one above. A workspace gathers the sources, notes, experiments and agent runs for one research question."
            />
          )}

          {query.status === 'success' && query.data.items.length > 0 && (
            <>
              <WorkspaceLedger workspaces={query.data.items} newIds={newIds} />
              {query.data.items.length < query.data.total && (
                <div className="mt-4 flex items-center gap-3">
                  <Button variant="secondary" onClick={loadMore} loading={loadingMore}>
                    Show more
                  </Button>
                  <span className="type-meta text-subtle-foreground">
                    Showing {query.data.items.length} of {query.data.total}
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
