import { ChevronLeft, FileText, FolderSearch, Pencil } from 'lucide-react'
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
import { countWorkspacePapers, getWorkspace, type Workspace } from './api'
import { DeleteWorkspaceDialog } from './DeleteWorkspaceDialog'
import { exactDateTime, longDate, timeAgo } from '@/lib/format'
import { WorkspaceEditForm } from './WorkspaceEditForm'
import { WorkspaceExperiments, WorkspaceGaps } from './WorkspaceRecords'
import { WorkspaceSynthesis } from './WorkspaceSynthesis'

const module = getModule('workspace')
const library = getModule('library')

function BackLink() {
  return (
    <Link
      to="/workspace"
      className="mb-6 -ml-1 inline-flex items-center gap-1 rounded-xs type-body text-muted-foreground no-underline hover:text-foreground [&_svg]:size-4"
    >
      <ChevronLeft aria-hidden="true" /> All workspaces
    </Link>
  )
}

/** /workspace/:workspaceId: one workspace, editable in place. Data from GET /api/v1/workspaces/{id}. */
export function WorkspaceDetailPage() {
  const { workspaceId = '' } = useParams()
  // Depends on the id, so navigating to another workspace fetches that one.
  const fetcher = useCallback((signal: AbortSignal) => getWorkspace(workspaceId, signal), [workspaceId])
  const query = useApiQuery(fetcher)
  useDocumentTitle(query.status === 'success' ? query.data.name : module.name)

  return (
    <DocumentLayout>
      <BackLink />
      {query.status === 'loading' && <DetailSkeleton />}
      {query.status === 'error' &&
        // A malformed id (422) means the same thing to the user as a missing one (404).
        (query.error.status === 404 || query.error.status === 422 ? (
          <EmptyState
            icon={FolderSearch}
            tone={STAGE_STYLES.orchestrate.text}
            title="Workspace not found"
            description="It may have been deleted, or the link is incomplete. Your workspaces are all listed on the Research Workspace page."
            actions={
              <Button asChild variant="secondary" size="sm">
                <Link to="/workspace">All workspaces</Link>
              </Button>
            }
          />
        ) : (
          <ErrorNotice title="Couldn't load this workspace" error={query.error} onRetry={query.reload} />
        ))}
      {query.status === 'success' && <WorkspaceDetail workspace={query.data} onChange={(w) => query.setData(() => w)} />}
    </DocumentLayout>
  )
}

function WorkspaceDetail({ workspace, onChange }: { workspace: Workspace; onChange: (w: Workspace) => void }) {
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
    <>
      {/* Context row: where this is, and (outside edit mode) what you can do to it. */}
      <div className="mb-5 flex min-h-8 flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-3">
          <ModuleGlyph module={module} size="sm" />
          <span className="type-meta text-muted-foreground">{module.name}</span>
        </span>
        {!editing && (
          <div className="flex items-center gap-2">
            <Button ref={editButton} variant="secondary" onClick={() => setEditing(true)}>
              <Pencil /> Edit
            </Button>
            <DeleteWorkspaceDialog
              workspace={workspace}
              onDeleted={() => {
                toast({ title: 'Workspace deleted', description: workspace.name, tone: 'success' })
                navigate('/workspace', { replace: true }) // the deleted page shouldn't stay in history
              }}
            />
          </div>
        )}
      </div>

      {editing ? (
        <WorkspaceEditForm
          workspace={workspace}
          onCancel={stopEditing}
          onSaved={(updated) => {
            onChange(updated)
            toast({ title: 'Changes saved', description: updated.name, tone: 'success' })
            stopEditing()
          }}
        />
      ) : (
        <header className="mb-10">
          <h1 className="m-0 type-title break-words text-foreground">{workspace.name}</h1>
          {workspace.description ? (
            <p className="mt-3 mb-0 type-lead whitespace-pre-line text-muted-foreground">{workspace.description}</p>
          ) : (
            <p className="mt-3 mb-0 type-lead text-subtle-foreground">
              No description.{' '}
              <Button variant="link" className="type-lead" onClick={() => setEditing(true)}>
                Add one
              </Button>
            </p>
          )}
          <dl className="m-0 mt-6 flex flex-wrap gap-x-8 gap-y-2 type-meta">
            <div className="flex gap-1.5">
              <dt className="text-subtle-foreground">Created</dt>
              <dd className="m-0 text-foreground">
                <time dateTime={workspace.created_at} title={exactDateTime(workspace.created_at)}>
                  {longDate(workspace.created_at)}
                </time>
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-subtle-foreground">Edited</dt>
              <dd className="m-0 text-foreground">
                <time dateTime={workspace.updated_at} title={exactDateTime(workspace.updated_at)}>
                  {timeAgo(workspace.updated_at)}
                </time>
              </dd>
            </div>
          </dl>
        </header>
      )}

      <WorkspaceSources workspaceId={workspace.id} />
      <WorkspaceSynthesis workspaceId={workspace.id} />
      <WorkspaceGaps workspaceId={workspace.id} />
      <WorkspaceExperiments workspaceId={workspace.id} />
    </>
  )
}

/**
 * The papers this workspace builds on. They live in the Library; this section
 * says how many there are and opens the Library filtered to them.
 */
function WorkspaceSources({ workspaceId }: { workspaceId: string }) {
  const fetcher = useCallback((signal: AbortSignal) => countWorkspacePapers(workspaceId, signal), [workspaceId])
  const query = useApiQuery(fetcher)
  const libraryLink = `${library.path}?workspace=${encodeURIComponent(workspaceId)}`

  return (
    <section aria-labelledby="sources-title" className="border-t border-border pt-8">
      <h2 id="sources-title" className="m-0 mb-1 type-heading text-foreground">
        Sources
      </h2>
      <p className="m-0 mb-4 type-body text-muted-foreground">The papers this line of research builds on.</p>
      {query.status === 'loading' && <span aria-hidden="true" className="skeleton block h-16 w-full" />}
      {query.status === 'error' && <ErrorNotice size="sm" title="Couldn't count this workspace's papers" error={query.error} onRetry={query.reload} />}
      {query.status === 'success' && query.data === 0 && (
        <EmptyState
          size="sm"
          icon={FileText}
          tone={STAGE_STYLES.collect.text}
          preview="list"
          title="No sources yet"
          description="Papers come from your Research Library. Upload them there with this workspace chosen, and they're linked here. Then you can start a research synthesis over them here."
          actions={
            <Button asChild variant="secondary" size="sm">
              <Link to={libraryLink}>Add papers in the Library</Link>
            </Button>
          }
        />
      )}
      {query.status === 'success' && query.data > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-card px-5 py-4 shadow-raised">
          <span className="flex items-center gap-3">
            <FileText aria-hidden="true" className={`size-4 ${STAGE_STYLES.collect.text}`} />
            <span className="type-subheading text-foreground">{query.data === 1 ? '1 paper' : `${query.data} papers`}</span>
          </span>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" size="sm">
              <Link to={libraryLink}>Open in the Library</Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link to={`/library/search?workspace=${encodeURIComponent(workspaceId)}`}>Search inside them</Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link to={`/graph?workspace=${encodeURIComponent(workspaceId)}`}>See the graph</Link>
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

function DetailSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-4">
      <span className="skeleton h-7 w-40" />
      <span className="skeleton mt-2 h-9 w-3/4" />
      <span className="skeleton h-4 w-full" />
      <span className="skeleton h-4 w-2/3" />
      <span className="sr-only" role="status">
        Loading workspace
      </span>
    </div>
  )
}
