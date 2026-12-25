import { CircleCheck, CircleDot, CircleX, FolderOpen, Hourglass, type LucideIcon, RotateCw, Trash2, Workflow as WorkflowIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { getModule, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ConsoleLayout } from '@/layouts/ConsoleLayout'
import { ApiError } from '@/lib/api-client'
import { exactDateTime, timeAgo } from '@/lib/format'
import { cn } from '@/lib/utils'
import { deleteWorkflow, getWorkflow, listWorkflows, resumeWorkflow, type Workflow, type WorkflowSummary } from './api'
import { canResume, isActive, plural, POLL_MS, WORKFLOW_STATUS, workflowTitle } from './presentation'
import { WorkflowView } from './WorkflowView'

const module = getModule('agents')
const tone = STAGE_STYLES[module.stage].text

/** /agents and /agents/:workflowId: the research workflows, and the one selected. */
export function WorkflowsPage() {
  const { workflowId } = useParams()
  const list = useApiQuery(listWorkflows)
  const setList = list.setData
  useDocumentTitle(module.name)

  // The selected run reports its progress here, so the ledger shows it too.
  const onProgress = useCallback(
    (w: Workflow) => setList((current) => ({ items: current.items.map((item) => (item.id === w.id ? { ...item, ...summaryOf(w) } : item)) })),
    [setList],
  )

  if (list.status === 'success' && !workflowId && list.data.items.length > 0) {
    return <Navigate to={`/agents/${list.data.items[0].id}`} replace />
  }

  return (
    <ConsoleLayout
      header={<IndexHeader isPageTitle={!workflowId} />}
      ledgerLabel="Research workflows"
      ledger={
        <div className="grid gap-2 p-3">
          {list.status === 'loading' && <span aria-hidden="true" className="skeleton block h-24" />}
          {list.status === 'error' && <ErrorNotice size="sm" title="Couldn't load the workflows" error={list.error} onRetry={list.reload} />}
          {list.status === 'success' && <Ledger items={list.data.items} selectedId={workflowId ?? null} />}
        </div>
      }
      main={
        workflowId ? (
          <Selected
            key={workflowId}
            id={workflowId}
            onProgress={onProgress}
            onDeleted={() => setList((current) => ({ items: current.items.filter((w) => w.id !== workflowId) }))}
          />
        ) : list.status === 'success' ? (
          <div className="p-4 md:p-6">
            <EmptyState
              icon={WorkflowIcon}
              tone={tone}
              title="No research workflows yet"
              description="A workflow reads 2 to 5 papers of a workspace in order: it analyzes each one, compares them, finds recurring limitations and gaps, and writes a synthesis in which every sentence cites the statements and passages it rests on. Start one from a workspace's page."
              actions={
                <Button asChild variant="secondary" size="sm">
                  <Link to="/workspace">
                    <FolderOpen /> Choose a workspace
                  </Link>
                </Button>
              }
            />
          </div>
        ) : null
      }
    />
  )
}

function summaryOf(w: Workflow): WorkflowSummary {
  const { steps: _steps, comparison_id: _c, gap_analysis_id: _g, synthesis: _s, model: _m, synthesizer_version: _v, ...summary } = w
  return summary
}

/** With a workflow open, its own title is the page's h1; without one, the module's name is. */
function IndexHeader({ isPageTitle }: { isPageTitle: boolean }) {
  const Name = isPageTitle ? 'h1' : 'span'
  return (
    <header className="grid gap-1 border-b border-border bg-sheet px-4 py-4 md:px-6">
      <Name className={cn('m-0 type-meta', tone)}>{module.name}</Name>
      <p className="m-0 max-w-reading type-body text-muted-foreground">
        One coordinated workflow over a workspace’s papers, built from Axiom’s own analysis, comparison and gap finding. It never adds findings of its own: each
        sentence cites checked statements, and those cite the papers’ passages.
      </p>
    </header>
  )
}

const STATUS_MARK: Record<WorkflowSummary['status'] | 'interrupted', { icon: LucideIcon; variant: 'neutral' | 'primary' | 'success' | 'danger' | 'warning'; label: string }> = {
  queued: { icon: Hourglass, variant: 'neutral', label: WORKFLOW_STATUS.queued },
  running: { icon: CircleDot, variant: 'primary', label: WORKFLOW_STATUS.running },
  completed: { icon: CircleCheck, variant: 'success', label: WORKFLOW_STATUS.completed },
  failed: { icon: CircleX, variant: 'danger', label: WORKFLOW_STATUS.failed },
  interrupted: { icon: CircleX, variant: 'warning', label: 'Interrupted' },
}

/** A workflow's status: an icon and its name, never color alone. */
function WorkflowStatusMark({ workflow }: { workflow: Pick<WorkflowSummary, 'status' | 'interrupted'> }) {
  const { icon: Icon, variant, label } = STATUS_MARK[workflow.interrupted ? 'interrupted' : workflow.status]
  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  )
}

function Ledger({ items, selectedId }: { items: WorkflowSummary[]; selectedId: string | null }) {
  return (
    <>
      <div className="grid gap-1 px-1">
        <h2 className="m-0 type-subheading text-foreground">{plural(items.length, 'workflow')}</h2>
        <p className="m-0 type-meta text-subtle-foreground">
          Start one from a{' '}
          <Link to="/workspace" className="rounded-xs text-primary no-underline hover:underline">
            workspace’s page
          </Link>
          .
        </p>
      </div>
      {items.length > 0 && (
        <ol role="list" className="m-0 grid list-none gap-1 p-0">
          {items.map((w) => {
            const selected = w.id === selectedId
            return (
              <li key={w.id}>
                <Link
                  to={`/agents/${w.id}`}
                  aria-current={selected ? 'page' : undefined}
                  className={cn(
                    'grid gap-1 rounded-sm px-2.5 py-2 no-underline transition-colors',
                    selected ? 'bg-card shadow-raised ring-1 ring-primary/40' : 'hover:bg-accent',
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate type-body font-semibold text-foreground">{w.workspace?.name ?? 'Deleted workspace'}</span>
                    <WorkflowStatusMark workflow={w} />
                  </span>
                  <span className="flex items-center justify-between gap-2 type-meta text-subtle-foreground">
                    <span className="truncate">
                      {isActive(w) ? `Step ${Math.min(w.steps_done + 1, w.steps_total)} of ${w.steps_total}` : plural(w.papers.length, 'paper')}
                    </span>
                    <time dateTime={w.created_at} title={exactDateTime(w.created_at)} className="shrink-0">
                      {timeAgo(w.created_at)}
                    </time>
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
      )}
    </>
  )
}

function Selected({ id, onProgress, onDeleted }: { id: string; onProgress: (w: Workflow) => void; onDeleted: () => void }) {
  const fetcher = useCallback((signal: AbortSignal) => getWorkflow(id, signal), [id])
  const query = useApiQuery(fetcher)
  const setData = query.setData
  const workflow = query.status === 'success' ? query.data : null
  const active = workflow ? isActive(workflow) : false

  // While it runs, refresh it: each step's state is saved as it changes. Nothing polls
  // once it has finished or stopped.
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const timer = window.setInterval(async () => {
      try {
        const fresh = await getWorkflow(id, controller.signal)
        setData(() => fresh)
        onProgress(fresh)
      } catch {
        // A missed refresh is retried on the next tick.
      }
    }, POLL_MS)
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [active, id, setData, onProgress])

  if (query.status === 'loading') {
    return (
      <div aria-hidden="true" className="grid gap-3 p-4 md:p-6">
        <span className="skeleton h-8 w-2/3" />
        <span className="skeleton h-40 w-full" />
        <span className="sr-only" role="status">
          Loading the workflow
        </span>
      </div>
    )
  }
  if (query.status === 'error') {
    return (
      <div className="p-4 md:p-6">
        {query.error.status === 404 || query.error.status === 422 ? (
          <EmptyState icon={WorkflowIcon} tone={tone} title="Workflow not found" description="It may have been deleted, or the link is incomplete." />
        ) : (
          <ErrorNotice title="Couldn't load the workflow" error={query.error} onRetry={query.reload} />
        )}
      </div>
    )
  }
  return (
    <WorkflowDetail
      workflow={query.data}
      onChange={(w) => {
        setData(() => w)
        onProgress(w)
      }}
      onDeleted={onDeleted}
    />
  )
}

function WorkflowDetail({ workflow, onChange, onDeleted }: { workflow: Workflow; onChange: (w: Workflow) => void; onDeleted: () => void }) {
  const toast = useToast()
  const [resuming, setResuming] = useState(false)
  useDocumentTitle(workflowTitle(workflow))

  async function resume() {
    setResuming(true)
    try {
      onChange(await resumeWorkflow(workflow.id))
      toast({ title: 'Workflow resumed', description: 'It continues at the step that stopped.', tone: 'success' })
    } catch (error) {
      toast({ title: 'Couldn’t resume the workflow', description: error instanceof ApiError ? error.message : String(error), tone: 'danger' })
    } finally {
      setResuming(false)
    }
  }

  return (
    <div className="grid gap-8 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="grid min-w-0 max-w-reading gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <WorkflowStatusMark workflow={workflow} />
            <span className="type-meta text-subtle-foreground">
              Started{' '}
              <time dateTime={workflow.created_at} title={exactDateTime(workflow.created_at)}>
                {timeAgo(workflow.created_at)}
              </time>
            </span>
          </div>
          <h1 className="m-0 type-heading text-foreground">{workflowTitle(workflow)}</h1>
          {workflow.workspace && (
            <Link to={`/workspace/${workflow.workspace.id}`} className="w-fit rounded-xs type-meta text-muted-foreground no-underline hover:text-foreground hover:underline">
              Open the workspace
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canResume(workflow) && (
            <Button variant="primary" onClick={resume} loading={resuming}>
              <RotateCw /> Resume
            </Button>
          )}
          <DeleteWorkflow workflow={workflow} onDeleted={onDeleted} />
        </div>
      </header>
      <WorkflowView workflow={workflow} />
    </div>
  )
}

function DeleteWorkflow({ workflow, onDeleted }: { workflow: Workflow; onDeleted: () => void }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    setPending(true)
    setError(null)
    try {
      await deleteWorkflow(workflow.id)
      setOpen(false)
      onDeleted()
      toast({ title: 'Workflow deleted', tone: 'success' })
      navigate('/agents', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
      setPending(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        setOpen(next)
        setError(null)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="destructive" disabled={isActive(workflow)}>
          <Trash2 /> Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <div className="grid gap-2">
          <AlertDialogTitle>Delete this workflow?</AlertDialogTitle>
          <AlertDialogDescription>
            Its synthesis is deleted. The analyses, the comparison and the gap analysis it used stay where they are. This can’t be undone.
          </AlertDialogDescription>
        </div>
        {error && (
          <p role="alert" className="m-0 type-body text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="ghost" disabled={pending}>
              Cancel
            </Button>
          </AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} loading={pending}>
            <Trash2 /> Delete workflow
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
