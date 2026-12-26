import { Puzzle } from 'lucide-react'
import { useCallback, useId, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { getModule, getStage, STAGE_STYLES } from '@/app/modules'
import { AiUsageNote } from '@/components/AiUsageNote'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useToast } from '@/components/feedback/toast-context'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { PaperMark } from '@/components/PaperMark'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { ApiError } from '@/lib/api-client'
import { longDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  type CorpusPaper,
  findGaps,
  GAP_MAX,
  GAP_MIN,
  type GapAnalysisSummary,
  LETTERS,
  listAnalyses,
  listGapAnalyses,
  listPapers,
  listWorkspaces,
  PAPER_LIMIT,
  type Workspace,
} from './api'
import { corpusTitle } from './presentation'

const module = getModule('gaps')
const tone = STAGE_STYLES[module.stage].text

type Data = {
  papers: CorpusPaper[]
  total: number
  analyzed: Set<string>
  workspaces: Workspace[]
  earlier: GapAnalysisSummary[]
}

/**
 * /gaps(?workspace=<id> chosen already): choose what to read (a workspace's analyzed papers, or papers chosen by hand),
 * find possible gaps across them (one model request), and open earlier gap analyses.
 */
export function GapsIndexPage() {
  useDocumentTitle(module.name)
  const fetcher = useCallback(async (signal: AbortSignal): Promise<Data> => {
    const [papers, analyses, workspaces, earlier] = await Promise.all([listPapers(signal), listAnalyses(signal), listWorkspaces(signal), listGapAnalyses(signal)])
    return {
      papers: papers.items,
      total: papers.total,
      analyzed: new Set(analyses.items.map((a) => a.paper_id)),
      workspaces: workspaces.items,
      earlier: earlier.items,
    }
  }, [])
  const query = useApiQuery(fetcher)

  return (
    <DocumentLayout>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', tone)}>{getStage(module.stage).name}</span>}
        title={module.name}
        description="Look for possible gaps across a set of analyzed papers: limitations they share, directions they leave open, weaknesses in how the work is done, findings that conflict, and questions worth investigating. Each gap cites the papers it comes from and says how it is known."
      />
      {query.status === 'loading' && (
        <div aria-hidden="true" className="grid gap-3 rounded-md bg-card p-5 shadow-raised">
          <span className="skeleton h-6 w-1/3" />
          <span className="skeleton h-9 w-full" />
          <span className="skeleton h-4 w-2/3" />
          <span className="sr-only" role="status">
            Loading papers
          </span>
        </div>
      )}
      {query.status === 'error' && <ErrorNotice title="Couldn't load your papers" error={query.error} onRetry={query.reload} />}
      {query.status === 'success' && <Ready data={query.data} />}
    </DocumentLayout>
  )
}

function Ready({ data }: { data: Data }) {
  const analyzedPapers = data.papers.filter((p) => data.analyzed.has(p.id))
  if (analyzedPapers.length < GAP_MIN) {
    return (
      <div className="grid gap-10">
        <EmptyState
          icon={Puzzle}
          tone={tone}
          preview="list"
          title={`Analyze at least ${GAP_MIN} papers first`}
          description={`Gaps are found from papers' stored analyses: their limitations, future work, methods, datasets and results, each tied to its passages. ${
            analyzedPapers.length === 1 ? 'One paper is analyzed so far.' : 'No paper is analyzed yet.'
          }`}
          actions={
            <Button asChild variant="primary" size="sm">
              <Link to="/intelligence">Analyze papers</Link>
            </Button>
          }
        />
        {data.earlier.length > 0 && <Earlier items={data.earlier} />}
      </div>
    )
  }
  return (
    <div className="grid gap-10">
      <CorpusPicker data={data} />
      {data.earlier.length > 0 && <Earlier items={data.earlier} />}
    </div>
  )
}

/** The server's order for a workspace: oldest first, undated last, then by title. */
function byYear(a: CorpusPaper, b: CorpusPaper): number {
  return (a.publication_year ?? 9999) - (b.publication_year ?? 9999) || a.title.localeCompare(b.title)
}

function CorpusPicker({ data }: { data: Data }) {
  const toast = useToast()
  const navigate = useNavigate()
  const id = useId()
  const asked = useSearchParams()[0].get('workspace')
  const usable = data.workspaces.filter((w) => data.papers.filter((p) => p.workspace_ids.includes(w.id) && data.analyzed.has(p.id)).length >= GAP_MIN)
  const linked = data.workspaces.find((w) => w.id === asked)
  const [mode, setMode] = useState<'workspace' | 'papers'>(linked || usable.length > 0 ? 'workspace' : 'papers')
  const [workspaceId, setWorkspaceId] = useState(linked?.id ?? usable[0]?.id ?? data.workspaces[0]?.id ?? '')
  const [selected, setSelected] = useState<string[]>([]) // in the order chosen: A, B, …
  const [running, setRunning] = useState(false)
  const [failure, setFailure] = useState<ApiError | null>(null)

  const members = data.papers.filter((p) => p.workspace_ids.includes(workspaceId)).sort(byYear)
  const memberAnalyzed = members.filter((p) => data.analyzed.has(p.id))
  const corpus = mode === 'workspace' ? memberAnalyzed.map((p) => p.id) : selected
  const count = corpus.length
  const problem =
    mode === 'workspace'
      ? !workspaceId
        ? 'Create a workspace and add papers to it, or choose papers by hand.'
        : memberAnalyzed.length < GAP_MIN
          ? `Analyze at least ${GAP_MIN} of this workspace’s papers first: ${memberAnalyzed.length} of ${members.length} ${memberAnalyzed.length === 1 ? 'is' : 'are'} analyzed.`
          : memberAnalyzed.length > GAP_MAX
            ? `This workspace has ${memberAnalyzed.length} analyzed papers; choose up to ${GAP_MAX} of them by hand.`
            : null
      : count < GAP_MIN
        ? `Choose ${GAP_MIN} to ${GAP_MAX} analyzed papers.`
        : null
  const set = [...corpus].sort().join(',')
  const existing = data.earlier.find((g) => g.papers.map((p) => p.paper_id).sort().join(',') === set)

  async function run() {
    setRunning(true)
    setFailure(null)
    try {
      const result = await findGaps(mode === 'workspace' ? { workspace_id: workspaceId } : { paper_ids: selected })
      toast({ title: 'Gaps found', description: `${result.gaps.filter((g) => g.status !== 'unsupported').length} possible gaps across ${result.papers.length} papers`, tone: 'success' })
      navigate(`/gaps/${result.id}`)
    } catch (error) {
      setFailure(error instanceof ApiError ? error : new ApiError(String(error), 0))
      setRunning(false)
    }
  }

  function toggle(paperId: string) {
    setSelected((current) => (current.includes(paperId) ? current.filter((x) => x !== paperId) : [...current, paperId]))
  }

  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-5 rounded-md bg-card p-5 shadow-raised">
      <h2 id={`${id}-title`} className="m-0 type-heading text-foreground">
        Choose the papers to read
      </h2>
      <Segmented
        legend="Read"
        name={`${id}-mode`}
        value={mode}
        onChange={(value) => setMode(value as 'workspace' | 'papers')}
        options={[
          { value: 'workspace', label: 'A workspace' },
          { value: 'papers', label: 'Papers I choose' },
        ]}
      />

      {mode === 'workspace' ? (
        <div className="grid gap-3">
          {data.workspaces.length > 0 ? (
            <div className="grid max-w-sm gap-1.5">
              <Label htmlFor={`${id}-workspace`}>Workspace</Label>
              <NativeSelect id={`${id}-workspace`} value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
                {data.workspaces.map((w) => {
                  const inIt = data.papers.filter((p) => p.workspace_ids.includes(w.id))
                  return (
                    <option key={w.id} value={w.id}>
                      {w.name} ({inIt.filter((p) => data.analyzed.has(p.id)).length} of {inIt.length} analyzed)
                    </option>
                  )
                })}
              </NativeSelect>
            </div>
          ) : (
            <p className="m-0 type-body text-muted-foreground">
              You have no workspaces yet.{' '}
              <Link to="/workspace" className="rounded-xs text-primary underline underline-offset-2">
                Create one
              </Link>{' '}
              and add papers to it, or choose papers by hand.
            </p>
          )}
          {members.length > 0 && (
            <ul role="list" aria-label="The workspace’s papers" className="m-0 grid list-none divide-y divide-border rounded-sm border border-border p-0">
              {members.map((p) => {
                const analyzed = data.analyzed.has(p.id)
                return (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className={cn('line-clamp-2 type-body', analyzed ? 'text-foreground' : 'text-subtle-foreground')}>{p.title}</span>
                      {!analyzed && <span className="block type-meta text-subtle-foreground">Not analyzed: left out</span>}
                    </span>
                    {p.publication_year && <span className="type-meta text-subtle-foreground tabular-nums">{p.publication_year}</span>}
                    {!analyzed && (
                      <Button asChild variant="ghost" size="sm">
                        <Link to={`/intelligence/${p.id}`}>Analyze</Link>
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : (
        <PaperChoice papers={data.papers.filter((p) => data.analyzed.has(p.id))} selected={selected} onToggle={toggle} total={data.total} />
      )}

      {failure && <ErrorNotice title="Couldn't find gaps in these papers" error={failure} onRetry={running ? undefined : run} />}

      {running ? (
        <p role="status" className="m-0 type-body text-muted-foreground">
          Reading {count} papers’ analyses for possible gaps, in one request. This takes about 5 to 30 seconds.
        </p>
      ) : (
        <div className="grid gap-2">
          {problem && <p className="m-0 type-meta text-warning">{problem}</p>}
          {!problem && existing && (
            <p className="m-0 type-body text-muted-foreground">
              Gaps were found in these papers on {longDate(existing.generated_at)}.{' '}
              <Link to={`/gaps/${existing.id}`} className="rounded-xs text-primary underline underline-offset-2">
                Open them
              </Link>
              , or find them again to replace them.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={run} disabled={!!problem}>
              <Puzzle /> {existing ? 'Find gaps again' : problem ? 'Find gaps' : `Find gaps in ${count} papers`}
            </Button>
            <span className="type-meta text-subtle-foreground"><AiUsageNote /> Only the papers’ analyses and the passages they cite are read.</span>
          </div>
        </div>
      )}
    </section>
  )
}

function PaperChoice({ papers, selected, onToggle, total }: { papers: CorpusPaper[]; selected: string[]; onToggle: (id: string) => void; total: number }) {
  const full = selected.length >= GAP_MAX
  return (
    <div className="grid gap-2">
      <p className="m-0 flex flex-wrap justify-between gap-2 type-meta text-subtle-foreground">
        <span>
          Analyzed papers. They’re lettered in the order you choose them, {GAP_MIN} to {GAP_MAX}.
        </span>
        <span role="status" className="tabular-nums">
          {selected.length > 0 && `${selected.length} chosen`}
        </span>
      </p>
      <ul role="list" className="m-0 grid list-none divide-y divide-border rounded-sm border border-border p-0">
        {papers.map((p) => {
          const position = selected.indexOf(p.id)
          return (
            <li key={p.id}>
              <label className={cn('flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors hover:bg-card-hover', full && position < 0 && 'cursor-not-allowed')}>
                <input
                  type="checkbox"
                  checked={position >= 0}
                  disabled={full && position < 0}
                  onChange={() => onToggle(p.id)}
                  className="size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed"
                />
                <span className="line-clamp-2 min-w-0 flex-1 type-body text-foreground">{p.title}</span>
                {p.publication_year && <span className="type-meta text-subtle-foreground tabular-nums">{p.publication_year}</span>}
                <span className="grid w-5 shrink-0 place-items-center">{position >= 0 && <PaperMark letter={LETTERS[position]} />}</span>
              </label>
            </li>
          )
        })}
      </ul>
      {total > PAPER_LIMIT && <p className="m-0 type-meta text-subtle-foreground">Showing analyzed papers among the {PAPER_LIMIT} most recently added.</p>}
    </div>
  )
}

/** Earlier gap analyses, newest first. */
function Earlier({ items }: { items: GapAnalysisSummary[] }) {
  return (
    <section aria-labelledby="earlier-title" className="grid gap-3">
      <h2 id="earlier-title" className="m-0 type-heading text-foreground">
        Earlier gap analyses
      </h2>
      <ul className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-md bg-card p-0 shadow-raised">
        {items.map((g) => (
          <li key={g.id}>
            <Link to={`/gaps/${g.id}`} className="grid gap-1.5 px-4 py-3.5 no-underline transition-colors hover:bg-card-hover focus-visible:outline-offset-[-2px]">
              <span className="type-subheading text-foreground">{corpusTitle(g.papers.length, g.workspace)}</span>
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                {g.papers.map((p) => (
                  <span key={p.letter} className="flex min-w-0 max-w-full items-center gap-1.5 type-meta text-muted-foreground">
                    <PaperMark letter={p.letter} />
                    <span className="truncate">{p.title}</span>
                  </span>
                ))}
              </span>
              <span className="type-meta text-subtle-foreground">
                Found {longDate(g.generated_at)}: {countText(g.counts)}
                {g.stale ? ', out of date' : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function countText(counts: GapAnalysisSummary['counts']): string {
  const total = counts.stated + counts.pattern + counts.hypothesis
  if (total === 0) return 'no gaps with evidence'
  const part = (n: number, one: string, many: string) => (n > 0 ? `${n} ${n === 1 ? one : many}` : null)
  return [part(counts.stated, 'stated by the papers', 'stated by the papers'), part(counts.pattern, 'pattern', 'patterns'), part(counts.hypothesis, 'hypothesis', 'hypotheses')]
    .filter(Boolean)
    .join(', ')
}
