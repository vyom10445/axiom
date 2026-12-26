import { ChevronLeft, FolderSearch, Search, SearchX, TextSearch } from 'lucide-react'
import { useCallback, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { getModule, STAGE_STYLES } from '@/app/modules'
import { EmptyState } from '@/components/EmptyState'
import { ErrorNotice } from '@/components/ErrorNotice'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { DocumentLayout } from '@/layouts/DocumentLayout'
import { cn } from '@/lib/utils'
import { listWorkspaceOptions, type PassageHit, searchPassages, type UnsearchableReason, type WorkspaceOption } from './api'

const module = getModule('library')
const tone = STAGE_STYLES[module.stage].text

const REASON: Record<UnsearchableReason, string> = {
  no_file: 'no PDF attached',
  not_extracted: 'its text hasn’t been extracted',
  no_text: 'its PDF has no readable text',
  embedding_pending: 'still being indexed',
  embedding_failed: 'indexing failed',
  outdated_model: 'indexed with an older model',
}

/**
 * /library/search?q=&workspace=: find passages inside the user's papers by meaning
 * (POST /search). It finds; it doesn't answer: results are the papers' own words, each
 * opening its page in the Reader. Runs on Axiom's own server, so it spends no AI quota.
 */
export function SearchPage() {
  useDocumentTitle('Search inside your papers')
  const [params, setParams] = useSearchParams()
  const q = (params.get('q') ?? '').trim()
  const workspaceId = params.get('workspace') ?? ''
  const workspaces = useApiQuery(listWorkspaceOptions)

  return (
    <DocumentLayout>
      <Link to={module.path} className="mb-6 -ml-1 inline-flex items-center gap-1 rounded-xs type-body text-muted-foreground no-underline hover:text-foreground [&_svg]:size-4">
        <ChevronLeft aria-hidden="true" /> {module.name}
      </Link>
      <PageHeader
        icon={<ModuleGlyph module={module} />}
        meta={<span className={cn('type-meta', tone)}>{module.name}</span>}
        title="Search inside your papers"
        description="Ask in your own words. Axiom finds the passages closest in meaning, even when they use different words, and shows where each one is."
      />
      <div className="grid grid-cols-1 gap-10">
        <SearchForm
          key={`${q}|${workspaceId}`}
          q={q}
          workspaceId={workspaceId}
          workspaces={workspaces.status === 'success' ? workspaces.data : []}
          onSearch={(text, workspace) => setParams({ ...(text && { q: text }), ...(workspace && { workspace }) })}
        />
        {q ? (
          <Results q={q} workspaceId={workspaceId} />
        ) : (
          <EmptyState
            icon={TextSearch}
            tone={tone}
            preview="list"
            title="What are you looking for?"
            description="A question or a description works better than a single word: “how is overfitting prevented” rather than “dropout”. To find a paper by its title or author, use the search on the Library page."
          />
        )}
      </div>
    </DocumentLayout>
  )
}

/** Keyed by the URL's search, so Back restores what was typed. */
function SearchForm({ q, workspaceId, workspaces, onSearch }: { q: string; workspaceId: string; workspaces: WorkspaceOption[]; onSearch: (q: string, workspace: string) => void }) {
  const id = useId()
  const [text, setText] = useState(q)
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim()) onSearch(text.trim(), workspaceId)
      }}
      className="grid grid-cols-1 gap-3 rounded-md bg-card p-4 shadow-raised md:p-5"
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor={id} className="sr-only">
          What to look for
        </label>
        <Input id={id} type="search" value={text} maxLength={300} autoComplete="off" autoFocus={!q} onChange={(e) => setText(e.target.value)} placeholder="How do they handle long sequences?" className="h-10 min-w-0 text-base sm:flex-1" />
        <Button type="submit" variant="primary" size="lg" disabled={!text.trim()}>
          <Search /> Search
        </Button>
      </div>
      {(workspaces.length > 0 || workspaceId) && (
        <NativeSelect aria-label="Papers to search" value={workspaceId} onChange={(e) => onSearch(text.trim(), e.target.value)} className="w-full sm:w-72">
          <option value="">Every paper in your Library</option>
          {workspaceId && !workspaces.some((w) => w.id === workspaceId) && <option value={workspaceId}>Unknown workspace</option>}
          {workspaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </NativeSelect>
      )}
    </form>
  )
}

const count = (n: number, one: string) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`

function Results({ q, workspaceId }: { q: string; workspaceId: string }) {
  const fetcher = useCallback((signal: AbortSignal) => searchPassages(q, workspaceId || null, signal), [q, workspaceId])
  const search = useApiQuery(fetcher)

  if (search.status === 'loading') {
    return (
      <div className="grid gap-3">
        <p role="status" className="m-0 type-body text-muted-foreground">
          Searching. The first search after Axiom starts takes longer, while the search model loads.
        </p>
        {[0, 1, 2].map((i) => (
          <span key={i} aria-hidden="true" className="skeleton block h-28 w-full" />
        ))}
      </div>
    )
  }
  if (search.status === 'error') {
    return search.error.status === 404 || search.error.status === 422 ? (
      <EmptyState
        icon={FolderSearch}
        tone={tone}
        title="Workspace not found"
        description="It may have been deleted, or the link is incomplete."
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link to={`/library/search?q=${encodeURIComponent(q)}`}>Search every paper instead</Link>
          </Button>
        }
      />
    ) : (
      <ErrorNotice title="Couldn't search your papers" error={search.error} onRetry={search.reload} />
    )
  }

  const { results, unsearchable, searched_paper_count: papers, searched_chunk_count: passages } = search.data
  return (
    <section aria-labelledby="passages-title" className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="passages-title" className="m-0 type-heading text-foreground">
          Closest passages
        </h2>
        <span role="status" className="type-meta text-subtle-foreground">
          {count(results.length, 'passage')} from {count(passages, 'passage')} in {count(papers, 'paper')}
        </span>
      </div>

      {results.length === 0 ? (
        <EmptyState
          icon={SearchX}
          tone={tone}
          title={papers === 0 ? 'No papers to search yet' : 'No passage is close enough'}
          description={
            papers === 0
              ? 'A paper can be searched once its PDF has been read and indexed.'
              : 'Your papers may not discuss this. Try describing it another way, or look in the wider literature.'
          }
          actions={
            <Button asChild variant="secondary" size="sm">
              {papers === 0 ? <Link to="/library">Go to the Library</Link> : <Link to={`/discovery?q=${encodeURIComponent(q)}`}>Search Discovery</Link>}
            </Button>
          }
        />
      ) : (
        <>
          <p className="m-0 max-w-reading type-body text-muted-foreground">
            Closest in meaning first. These are passages on the subject, not an answer: a close one can still not say what you asked.
          </p>
          <ol role="list" className="m-0 grid list-none grid-cols-1 gap-3 p-0">
            {results.map((hit) => (
              <Passage key={`${hit.paper_id}:${hit.chunk_index}`} hit={hit} />
            ))}
          </ol>
        </>
      )}

      {unsearchable.length > 0 && (
        <div className="grid gap-1.5 border-t border-border pt-4">
          <h3 className="m-0 type-subheading text-foreground">Not searched</h3>
          <ul role="list" className="m-0 grid list-none gap-1 p-0">
            {unsearchable.map((p) => (
              <li key={p.paper_id} className="type-body text-muted-foreground">
                <Link to={`/library/${p.paper_id}`} className="rounded-xs text-primary underline underline-offset-2">
                  {p.title}
                </Link>
                : {REASON[p.reason]}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

const LONG = 420

function Passage({ hit }: { hit: PassageHit }) {
  const [open, setOpen] = useState(false)
  const pages = hit.start_page === hit.end_page ? `p. ${hit.start_page}` : `pp. ${hit.start_page}–${hit.end_page}`
  return (
    <li className="grid min-w-0 grid-cols-1 gap-2 rounded-md bg-card p-4 shadow-raised" data-passage={hit.rank}>
      <div className="min-w-0">
        <p className="m-0 type-subheading break-words text-foreground">{hit.paper_title}</p>
        <p className="m-0 mt-0.5 type-meta text-subtle-foreground">
          {[hit.section, pages, `similarity ${hit.similarity.toFixed(2)}`].filter(Boolean).join(', ')}
        </p>
      </div>
      <p className={cn('m-0 type-body break-words text-muted-foreground', !open && 'line-clamp-4')}>{hit.text}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Link to={`/reader/${hit.paper_id}?page=${hit.start_page}`} className="rounded-xs type-body text-primary no-underline hover:underline">
          Open page {hit.start_page} in the Reader
        </Link>
        {hit.text.length > LONG && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="cursor-pointer rounded-xs type-body text-muted-foreground hover:text-foreground">
            {open ? 'Show less' : 'Show the whole passage'}
          </button>
        )}
      </div>
    </li>
  )
}
