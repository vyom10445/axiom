import { Network } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { CanvasLayout } from '@/layouts/CanvasLayout'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { cn } from '@/lib/utils'
import { getGraph, listWorkspaces, type NodeKind, type ResearchGraph, type Workspace } from './api'
import { GraphCanvas } from './GraphCanvas'
import { adjacency, countKinds, defaultView, FILTER_KINDS, visibleGraph, type GraphView } from './graph-model'
import { GraphPanel } from './GraphPanel'
import { layoutGraph, type Point } from './layout'
import { KindGlyph } from './NodeShape'
import { KIND_LABEL, plural } from './presentation'
import { useOpenAlexLinking } from './useOpenAlexLinking'

/**
 * /graph?workspace=&node=&focus=: the Research Graph of the Library or of one workspace.
 * The scope, the selected node and the focus live in the URL (a link reopens the same view);
 * the filters are local.
 */
export function GraphPage() {
  useDocumentTitle('Research Graph')
  const [params, setParams] = useSearchParams()
  const workspaceId = params.get('workspace')
  const fetcher = useCallback((signal: AbortSignal) => getGraph(workspaceId, signal), [workspaceId])
  const query = useApiQuery(fetcher)
  const workspaces = useApiQuery(listWorkspaces)

  const setScope = (id: string) =>
    setParams(id ? { workspace: id } : {}, { replace: true, preventScrollReset: true })

  if (query.status === 'loading') {
    return (
      <div className="grid flex-1 place-items-center p-10" role="status">
        <span className="type-meta text-subtle-foreground">Building the graph</span>
      </div>
    )
  }
  if (query.status === 'error') {
    return (
      <DocumentLayout>
        <ErrorNotice title="Couldn’t build the graph" error={query.error} onRetry={query.reload} />
      </DocumentLayout>
    )
  }
  const scope = <ScopeSelect workspaces={workspaces.status === 'success' ? workspaces.data : []} value={workspaceId ?? ''} onChange={setScope} />
  if (query.data.papers_in_scope === 0) {
    return (
      <DocumentLayout>
        <div className="grid gap-6">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="m-0 type-title text-foreground">Research Graph</h1>
            {workspaceId && scope}
          </div>
          <EmptyState
            icon={Network}
            title={workspaceId ? 'This workspace has no papers yet' : 'The graph grows with your library'}
            description="Papers become nodes, linked to their authors, the methods and datasets their analyses name, OpenAlex’s topics, and the papers they cite."
            actions={
              <>
                <Button asChild variant="primary" size="sm">
                  <Link to="/library">Add papers</Link>
                </Button>
                <Button asChild variant="secondary" size="sm">
                  <Link to="/discovery">Find papers</Link>
                </Button>
              </>
            }
          />
        </div>
      </DocumentLayout>
    )
  }
  return (
    <Workbench
      key={workspaceId ?? 'library'}
      graph={query.data}
      scope={scope}
      refresh={async () => {
        const fresh = await getGraph(workspaceId)
        query.setData(() => fresh)
      }}
    />
  )
}

function ScopeSelect({ workspaces, value, onChange }: { workspaces: Workspace[]; value: string; onChange: (id: string) => void }) {
  return (
    <NativeSelect aria-label="Papers in the graph" value={value} onChange={(event) => onChange(event.target.value)} className="w-56">
      <option value="">Every paper in your Library</option>
      {workspaces.map((workspace) => (
        <option key={workspace.id} value={workspace.id}>
          {workspace.name}
        </option>
      ))}
    </NativeSelect>
  )
}

function Workbench({ graph, scope, refresh }: { graph: ResearchGraph; scope: React.ReactNode; refresh: () => Promise<void> }) {
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState<Omit<GraphView, 'focus'>>(() => defaultView(graph))
  const [linking, link] = useOpenAlexLinking(refresh)

  const byId = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes])
  const adj = useMemo(() => adjacency(graph), [graph])
  const selectedId = params.get('node')
  const selected = (selectedId && byId.get(selectedId)) || null
  const focus = params.get('focus')
  const visible = useMemo(() => visibleGraph(graph, { ...view, focus }, adj), [graph, view, focus, adj])

  // Each new view starts from the last positions, so the picture moves as little as it can.
  const [positions, setPositions] = useState<Map<string, Point>>(() => layoutGraph(visible.nodes, visible.edges))
  const laidOut = useRef(visible)
  useEffect(() => {
    if (laidOut.current === visible) return
    laidOut.current = visible
    setPositions((previous) => layoutGraph(visible.nodes, visible.edges, previous))
  }, [visible])

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const counts = countKinds(graph.nodes)
  const hiddenTotal = visible.hidden.kinds + visible.hidden.single + visible.hidden.capped + visible.hidden.unlinked
  const toggleKind = (kind: NodeKind) =>
    setView((current) => {
      const kinds = new Set(current.kinds)
      if (kinds.has(kind)) kinds.delete(kind)
      else kinds.add(kind)
      return { ...current, kinds }
    })

  const toolbar = (
    <div className="grid gap-2.5 border-b border-border px-4 py-2.5 md:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="m-0 type-heading text-foreground">Research Graph</h1>
        {scope}
        {params.get('workspace') && (
          <Link to={`/gaps?workspace=${encodeURIComponent(params.get('workspace')!)}`} className="rounded-xs type-body text-primary no-underline hover:underline">
            Find gaps in these papers
          </Link>
        )}
        <span className="ml-auto type-meta text-subtle-foreground tabular-nums">
          {visible.nodes.length.toLocaleString()} of {plural(graph.nodes.length, 'node', 'nodes')}, {plural(graph.papers_in_scope, 'paper', 'papers')}
        </span>
      </div>
      <div role="group" aria-label="Kinds of node to show" className="flex flex-wrap items-center gap-1.5">
        {FILTER_KINDS.map((kind) => {
          const on = view.kinds.has(kind)
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={on}
              disabled={counts[kind] === 0}
              onClick={() => toggleKind(kind)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 type-meta transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
                on ? 'border-border bg-card text-foreground shadow-raised' : 'border-dashed border-border text-subtle-foreground hover:text-foreground',
              )}
            >
              <KindGlyph kind={kind} className={cn(!on && 'opacity-40')} />
              {KIND_LABEL[kind].many}
              <span className="tabular-nums text-subtle-foreground">{counts[kind].toLocaleString()}</span>
            </button>
          )
        })}
        <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 type-meta text-muted-foreground">
          <input
            type="checkbox"
            checked={view.sharedOnly}
            onChange={(event) => setView((current) => ({ ...current, sharedOnly: event.target.checked }))}
            className="size-3.5 accent-primary"
          />
          Only what links two or more papers
        </label>
      </div>
      {(hiddenTotal > 0 || focus || graph.truncated) && (
        <p className="m-0 type-meta text-muted-foreground" role="status">
          {[
            graph.truncated && `Only the ${graph.max_papers} papers added most recently are included.`,
            focus && byId.get(focus) && `Showing what’s linked to “${byId.get(focus)!.label}”.`,
            hiddenSummary(visible.hidden),
          ]
            .filter(Boolean)
            .join(' ')}{' '}
          {focus && (
            <button type="button" className="rounded-xs text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => update({ focus: null })}>
              Show the whole graph
            </button>
          )}
        </p>
      )}
    </div>
  )

  return (
    <CanvasLayout
      toolbar={toolbar}
      panelLabel="Graph details"
      stage={
        <GraphCanvas
          nodes={visible.nodes}
          edges={visible.edges}
          positions={positions}
          selected={selected?.id ?? null}
          onSelect={(id) => update({ node: id })}
          fitKey={focus ?? 'all'}
        />
      }
      panel={
        <GraphPanel
          graph={graph}
          byId={byId}
          selected={selected}
          focus={focus}
          onSelect={(id) => update({ node: id })}
          onFocus={(id) => update({ focus: id, node: id ?? selectedId })}
          linking={linking}
          onLink={link}
        />
      }
    />
  )
}

function hiddenSummary(hidden: { kinds: number; single: number; capped: number; unlinked: number }): string | null {
  const parts = [
    hidden.kinds > 0 && `${hidden.kinds.toLocaleString()} in kinds switched off`,
    hidden.single > 0 && `${hidden.single.toLocaleString()} linked to one paper only`,
    hidden.capped > 0 && `${hidden.capped.toLocaleString()} beyond the most connected`,
    hidden.unlinked > 0 && `${hidden.unlinked.toLocaleString()} whose links all lead to hidden nodes`,
  ].filter(Boolean)
  return parts.length ? `Hidden: ${parts.join('; ')}.` : null
}
